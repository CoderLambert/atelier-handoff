/**
 * @file 记录一次运行的公开正文、思考过程与工具调用顺序。
 * @implementation 按 SDK 输入标识关联响应归属，合并流式和完整回执中的 text 与 thinking 片段，生成可随正文持久化的有序片段且保持公开正文纯净。
 * @updated 2026-12-10T08:22:00-08:00
 */
import type {
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { TranscriptPart } from '#shared/sessions/ordered-transcript.js';
import { now, type Message } from '#shared/types.js';
import { MAX_STREAMING_UI_INPUT_CHARS, RENDER_UI_TOOL_NAME } from '#shared/ui-catalog/index.js';

type ContentBlockKind = 'text' | 'thinking';

type ContentBlock = Pick<TranscriptPart, 'id' | 'order' | 'at'> & {
  kind: ContentBlockKind;
  text: string;
  confirmed: boolean;
};
type Response = {
  owner: string;
  explicitOwner: boolean;
  blocks: ContentBlock[];
  streamedBlocks: Map<number, ContentBlock>;
  streamedTools: Map<number, { id: string; name: string }>;
};
type Reply = { blocks: ContentBlock[]; dirty: boolean };
type InputOwner = { id: string; order: number };
type ToolPosition = { id: string; name: string; order: number; at: string };

export class RunTranscript {
  private ordinal = 0;
  private readonly tools = new Map<string, ToolPosition>();
  private readonly observedTools: ToolPosition[] = [];
  private readonly replies = new Map<string, Reply>();
  private readonly owners = new Map<string, InputOwner>();
  private readonly responses = new Map<string, Response>();
  private readonly confirmed = new Map<string, string>();
  private readonly toolInputPreviews = new Map<string, string>();
  private readonly dirtyToolPreviews = new Set<string>();
  private sdkOwner?: InputOwner;
  private stream?: Response;

  nextOrder(): number {
    return ++this.ordinal;
  }

  toolPosition(id: string): ToolPosition | undefined {
    return this.tools.get(id);
  }

  takeObservedTools(): ToolPosition[] {
    return this.observedTools.splice(0);
  }

  associateInput(id: string | undefined, owner: string): void {
    const input = { id: owner, order: this.ordinal };
    if (id) this.owners.set(id, input);
    this.sdkOwner ??= input;
  }

  acknowledgeInput(id: string): void {
    this.inputOwner(id);
  }

  private observeTool(id: string, name: string): void {
    if (this.tools.has(id)) return;
    const position = { id, name, order: this.nextOrder(), at: now() };
    this.tools.set(id, position);
    this.observedTools.push(position);
  }

  acceptStream(
    frame: SDKPartialAssistantMessage,
    currentOwner: string,
    toolId: (sdkId: string) => string,
  ): void {
    const { event, user_message_uuid: inputId } = frame;
    if (event.type === 'message_start') {
      this.stream = this.response(event.message.id, currentOwner, inputId);
      return;
    }
    if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
      const id = toolId(event.content_block.id);
      this.observeTool(id, event.content_block.name);
      if (this.stream && event.content_block.name === RENDER_UI_TOOL_NAME) {
        this.stream.streamedTools.set(event.index, { id, name: event.content_block.name });
      }
      return;
    }
    const response = this.stream;
    if (!response) return;
    this.bindResponse(response, this.inputOwner(inputId));
    if (event.type === 'content_block_start' && event.content_block.type === 'text') {
      this.streamedBlock(response, event.index, 'text', event.content_block.text);
    } else if (event.type === 'content_block_start' && event.content_block.type === 'thinking') {
      this.streamedBlock(response, event.index, 'thinking', event.content_block.thinking);
    } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      const block = this.streamedBlock(response, event.index, 'text', '');
      if (!block.confirmed && event.delta.text) {
        block.text += event.delta.text;
        this.reply(response.owner).dirty = true;
      }
    } else if (event.type === 'content_block_delta' && event.delta.type === 'thinking_delta') {
      const block = this.streamedBlock(response, event.index, 'thinking', '');
      if (!block.confirmed && event.delta.thinking) {
        block.text += event.delta.thinking;
        this.reply(response.owner).dirty = true;
      }
    } else if (event.type === 'content_block_delta' && event.delta.type === 'input_json_delta') {
      const streamedTool = response.streamedTools.get(event.index);
      if (streamedTool && event.delta.partial_json) {
        const current = this.toolInputPreviews.get(streamedTool.id) ?? '';
        if (current.length < MAX_STREAMING_UI_INPUT_CHARS) {
          const next = (current + event.delta.partial_json).slice(0, MAX_STREAMING_UI_INPUT_CHARS);
          this.toolInputPreviews.set(streamedTool.id, next);
          this.dirtyToolPreviews.add(streamedTool.id);
        }
      }
    }
  }

  acceptAssistant(
    frame: SDKAssistantMessage,
    currentOwner: string,
    toolId: (sdkId: string) => string,
  ): string {
    const oldOwner = this.confirmed.get(frame.uuid);
    if (oldOwner) return oldOwner;
    const response = this.response(frame.message.id, currentOwner, frame.user_message_uuid);
    this.confirmed.set(frame.uuid, response.owner);
    if (frame.error) return response.owner;
    const { content } = frame.message;
    for (const [index, block] of content.entries()) {
      if (block.type === 'tool_use') {
        this.observeTool(toolId(block.id), block.name);
        continue;
      }
      let kind: ContentBlockKind;
      let text: string;
      if (block.type === 'text' && block.text) {
        kind = 'text';
        text = block.text;
      } else if (block.type === 'thinking' && block.thinking) {
        kind = 'thinking';
        text = block.thinking;
      } else {
        continue;
      }
      // Native SDK emits a receipt per block, and full content arrays are
      // also possible. The receipt replaces accumulated text instead of appending.
      const pending = [...response.streamedBlocks.values()].filter(
        (part) => part.kind === kind && !part.confirmed,
      );
      const indexed = content.length > 1 ? response.streamedBlocks.get(index) : undefined;
      const streamed =
        indexed && indexed.kind === kind
          ? indexed
          : (pending.find((part) => part.text === text) ?? pending[0]);
      const part = streamed ?? this.responseBlock(response, kind, '');
      if (part.text !== text) {
        part.text = text;
        this.reply(response.owner).dirty = true;
      }
      part.confirmed = true;
    }
    return response.owner;
  }

  fallback(owner: string, text: string): void {
    if (
      text &&
      !this.replies.get(owner)?.blocks.some((block) => block.kind === 'text' && block.text)
    )
      this.addBlock(owner, 'text', text);
  }

  takeToolInputPreviews(): Array<{ id: string; inputPreview: string }> {
    if (!this.dirtyToolPreviews.size) return [];
    const updates: Array<{ id: string; inputPreview: string }> = [];
    for (const id of this.dirtyToolPreviews) {
      const inputPreview = this.toolInputPreviews.get(id);
      if (inputPreview !== undefined) {
        updates.push({ id, inputPreview });
      }
    }
    this.dirtyToolPreviews.clear();
    return updates;
  }

  takeChanges(): Array<{ id: string } & Pick<Message, 'text' | 'transcriptParts'>> {
    const changes: Array<{ id: string; text: string; transcriptParts: TranscriptPart[] }> = [];
    for (const [id, reply] of this.replies) {
      if (!reply.dirty) continue;
      const transcriptParts: TranscriptPart[] = [];
      const chunks: string[] = [];
      let offset = 0;
      for (const block of reply.blocks) {
        if (!block.text) continue;
        if (block.kind === 'thinking') {
          transcriptParts.push({
            id: block.id,
            kind: 'thinking',
            order: block.order,
            at: block.at,
            start: 0,
            end: 0,
            thinking: block.text,
          });
          continue;
        }
        if (chunks.length) offset += 2;
        const end = offset + block.text.length;
        transcriptParts.push({
          id: block.id,
          order: block.order,
          at: block.at,
          start: offset,
          end,
        });
        chunks.push(block.text);
        offset = end;
      }
      changes.push({ id, text: chunks.join('\n\n'), transcriptParts });
      reply.dirty = false;
    }
    return changes;
  }

  private inputOwner(inputId?: string): InputOwner | undefined {
    const input = inputId ? this.owners.get(inputId) : undefined;
    if (input && (!this.sdkOwner || this.sdkOwner.order <= input.order)) this.sdkOwner = input;
    return input;
  }

  private response(id: string, currentOwner: string, inputId?: string): Response {
    const input = this.inputOwner(inputId);
    let response = this.responses.get(id);
    if (!response) {
      response = {
        owner: input?.id ?? this.sdkOwner?.id ?? currentOwner,
        explicitOwner: !!input,
        blocks: [],
        streamedBlocks: new Map(),
        streamedTools: new Map(),
      };
      this.responses.set(id, response);
    } else {
      this.bindResponse(response, input);
    }
    return response;
  }

  private bindResponse(response: Response, input: InputOwner | undefined): void {
    if (!input || response.explicitOwner) return;
    response.explicitOwner = true;
    if (response.owner === input.id) return;
    const previous = this.reply(response.owner);
    const moved = new Set(response.blocks);
    previous.blocks = previous.blocks.filter((block) => !moved.has(block));
    previous.dirty = true;
    const current = this.reply(input.id);
    current.blocks.push(...response.blocks);
    current.blocks.sort((a, b) => a.order - b.order);
    current.dirty = true;
    response.owner = input.id;
  }

  private reply(id: string): Reply {
    let reply = this.replies.get(id);
    if (!reply) {
      reply = { blocks: [], dirty: false };
      this.replies.set(id, reply);
    }
    return reply;
  }

  private addBlock(owner: string, kind: ContentBlockKind, text: string): ContentBlock {
    const order = this.nextOrder();
    const block: ContentBlock = {
      id: owner + ':' + order,
      kind,
      order,
      at: now(),
      text,
      confirmed: false,
    };
    const reply = this.reply(owner);
    reply.blocks.push(block);
    if (text) reply.dirty = true;
    return block;
  }

  private responseBlock(response: Response, kind: ContentBlockKind, text: string): ContentBlock {
    const block = this.addBlock(response.owner, kind, text);
    response.blocks.push(block);
    return block;
  }

  private streamedBlock(
    response: Response,
    index: number,
    kind: ContentBlockKind,
    text: string,
  ): ContentBlock {
    let block = response.streamedBlocks.get(index);
    if (!block) {
      block = this.responseBlock(response, kind, text);
      response.streamedBlocks.set(index, block);
    }
    return block;
  }
}
