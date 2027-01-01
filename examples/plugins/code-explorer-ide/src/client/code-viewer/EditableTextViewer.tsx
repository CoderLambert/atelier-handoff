/**
 * @file Connects a custom text viewer to one loaded Code Explorer draft.
 * @implementation Revokes the callback on unmount and compares the viewer's last observed content before editing the tab.
 * @updated 2027-01-01T03:11:25+08:00
 */
import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react';
import type {
  AtelierFileViewerRenderProps,
  AtelierRegisteredFileViewer,
} from '@atelier/plugin-sdk';

export function EditableTextViewer({
  viewer,
  file,
  write,
}: {
  viewer: AtelierRegisteredFileViewer;
  file: AtelierFileViewerRenderProps & { content: string };
  write?: (next: string) => boolean;
}) {
  const current = useRef({ content: file.content, write });
  useLayoutEffect(() => {
    current.current = { content: file.content, write };
    return () => {
      current.current.write = undefined;
    };
  }, [file.content, write]);
  const replaceDraft = useCallback((expected: string, next: string) => {
    const state = current.current;
    if (typeof next !== 'string' || state.content !== expected || !state.write?.(next))
      return false;
    state.content = next;
    return true;
  }, []);
  return viewer.render({ ...file, replaceDraft: write ? replaceDraft : undefined }) as ReactNode;
}
