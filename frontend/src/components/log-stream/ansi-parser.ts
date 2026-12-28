/**
 * @file 解析非交互式终端日志中的回车覆写（\r）、CSI 控制序列与 ANSI SGR 语义样式。
 * @implementation 将标准 16 色与高亮 SGR 码映射为工作台语义色调标识（success / warning / error / info / primary / muted），避免硬编码色值破坏亮暗主题对比度。
 * @updated 2026-12-26T12:30:00+08:00
 */
export type AnsiSemanticTone =
  | 'default'
  | 'muted'
  | 'error'
  | 'success'
  | 'warning'
  | 'info'
  | 'primary';

export interface AnsiSegment {
  readonly text: string;
  readonly tone: AnsiSemanticTone;
  readonly bold: boolean;
  readonly dim: boolean;
}

export interface ParsedLogLine {
  readonly lineNumber: number;
  readonly plainText: string;
  readonly segments: readonly AnsiSegment[];
  readonly isErrorLike: boolean;
}

// Matches CSI sequences; group 1 captures SGR parameters when final byte is 'm'.
// eslint-disable-next-line no-control-regex
const ANSI_CSI_RE = /\x1b\[([0-9;]*)([A-Za-z])/g;
// Strip OSC sequences such as hyperlinks or window title updates.
// eslint-disable-next-line no-control-regex
const ANSI_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;

const ERROR_LINE_RE =
  /(?:^|\s)(?:✖|✘|FAIL(?:ED)?|ERROR:?|ERR_[A-Z0-9_]+|AssertionError|TypeError|ReferenceError|SyntaxError|TimeoutError)(?:\s|$)|\[(?:ERROR|OUT-OF-SCOPE|CONFLICT)\]|\[exit=(?:[1-9]\d*)/i;

/**
 * Splits raw log text into lines while folding in-line `\r` progress overwrites
 * (e.g. `10%\r50%\r100%` -> `100%`) and normalizing `\r\n`.
 */
export function normalizeCarriageReturns(rawText: string): string[] {
  if (!rawText) return [];
  const unixNormalized = rawText.replace(/\r\n/g, '\n');
  const rawLines = unixNormalized.split('\n');
  // Drop trailing empty slot produced by final newline so line count matches terminal lines.
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop();
  }
  return rawLines.map((line) => {
    if (!line.includes('\r')) return line;
    const parts = line.split('\r');
    let current = '';
    for (const part of parts) {
      if (part.length === 0) continue;
      current = part.length >= current.length ? part : part + current.slice(part.length);
    }
    return current;
  });
}

function mapSgrColorCodeToTone(code: number): AnsiSemanticTone | null {
  switch (code) {
    case 30:
    case 90:
      return 'muted';
    case 31:
    case 91:
      return 'error';
    case 32:
    case 92:
      return 'success';
    case 33:
    case 93:
      return 'warning';
    case 34:
    case 36:
    case 94:
    case 96:
      return 'info';
    case 35:
    case 95:
      return 'primary';
    case 37:
    case 39:
    case 97:
      return 'default';
    default:
      return null;
  }
}

export function parseAnsiSegments(rawLine: string): {
  readonly plainText: string;
  readonly segments: readonly AnsiSegment[];
} {
  const cleanedOsc = rawLine.replace(ANSI_OSC_RE, '');
  if (!cleanedOsc.includes('\x1b[')) {
    return {
      plainText: cleanedOsc,
      segments: cleanedOsc ? [{ text: cleanedOsc, tone: 'default', bold: false, dim: false }] : [],
    };
  }

  const segments: AnsiSegment[] = [];
  let plain = '';
  let tone: AnsiSemanticTone = 'default';
  let bold = false;
  let dim = false;
  let lastIndex = 0;

  ANSI_CSI_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ANSI_CSI_RE.exec(cleanedOsc)) !== null) {
    if (match.index > lastIndex) {
      const chunk = cleanedOsc.slice(lastIndex, match.index);
      plain += chunk;
      segments.push({ text: chunk, tone, bold, dim });
    }
    lastIndex = match.index + match[0].length;

    const paramsRaw = match[1] ?? '';
    const finalByte = match[2];
    if (finalByte !== 'm') {
      continue;
    }

    const codes =
      paramsRaw.length === 0
        ? [0]
        : paramsRaw.split(';').map((part) => Number.parseInt(part || '0', 10));

    for (let i = 0; i < codes.length; i += 1) {
      const code = codes[i];
      if (code === undefined || Number.isNaN(code)) continue;
      if (code === 0) {
        tone = 'default';
        bold = false;
        dim = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 2) {
        dim = true;
      } else if (code === 22) {
        bold = false;
        dim = false;
      } else if (code === 38 || code === 48) {
        // Skip extended 256-color (38;5;n) or truecolor (38;2;r;g;b) sequences cleanly.
        const mode = codes[i + 1];
        if (mode === 5) i += 2;
        else if (mode === 2) i += 4;
      } else {
        const mapped = mapSgrColorCodeToTone(code);
        if (mapped !== null) {
          tone = mapped;
        }
      }
    }
  }

  if (lastIndex < cleanedOsc.length) {
    const tail = cleanedOsc.slice(lastIndex);
    plain += tail;
    segments.push({ text: tail, tone, bold, dim });
  }

  return {
    plainText: plain,
    segments,
  };
}

export function isErrorLikeLine(plainText: string): boolean {
  return ERROR_LINE_RE.test(plainText);
}

export function parseLogTextLines(rawText: string): ParsedLogLine[] {
  const normalized = normalizeCarriageReturns(rawText);
  return normalized.map((line, idx) => {
    const parsed = parseAnsiSegments(line);
    return {
      lineNumber: idx + 1,
      plainText: parsed.plainText,
      segments: parsed.segments,
      isErrorLike: isErrorLikeLine(parsed.plainText),
    };
  });
}
