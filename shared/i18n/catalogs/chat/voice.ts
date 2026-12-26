/**
 * @file 定义语音输入与朗读双语词条。
 * @implementation 维护 voice 与 voiceTts 词条。
 * @updated 2026-12-26T10:12:00-06:00
 */
export const chatVoice = {
  'voice.start': ['语音输入', 'Voice input'],
  'voice.stopAndTranscribe': ['停止录音并转写', 'Stop recording and transcribe'],
  'voice.cancel': ['取消语音输入', 'Cancel voice input'],
  'voice.transcribing': ['识别中…', 'Transcribing…'],
  'voice.emptyResult': [
    '未识别到有效语音内容，请重试。',
    'No speech recognized. Please try again.',
  ],
  'voice.emptyRecording': ['录音内容为空，请重试。', 'Recording was empty. Please try again.'],
  'voice.permissionDenied': [
    '未获得麦克风权限，请在系统设置中允许访问麦克风。',
    'Microphone permission denied. Allow microphone access in system settings.',
  ],
  'voice.deviceNotFound': ['未检测到可用麦克风设备。', 'No microphone device found.'],
  'voice.unsupported': [
    '当前环境不支持麦克风录音。',
    'Microphone recording is not supported in this environment.',
  ],
  'voice.startFailed': [
    '无法启动麦克风录音，请检查音频设备。',
    'Could not start microphone recording. Check your audio device.',
  ],
  'voice.transcribeFailed': [
    '语音识别失败，请检查「设置 → 语音识别」配置。',
    'Voice transcription failed. Check Settings → Voice STT.',
  ],
  'voiceTts.readAloud': ['朗读此消息', 'Read aloud'],
  'voiceTts.synthesizing': ['正在合成语音，点击取消', 'Synthesizing audio, click to cancel'],
  'voiceTts.stopPlayback': ['停止朗读', 'Stop playback'],
  'voiceTts.play': ['继续播放', 'Resume playback'],
  'voiceTts.startPlayback': ['播放', 'Play'],
  'voiceTts.pause': ['暂停播放', 'Pause playback'],
  'voiceTts.stop': ['停止', 'Stop'],
  'voiceTts.cancelSynthesis': ['取消合成', 'Cancel synthesis'],
  'voiceTts.dismiss': ['关闭提示', 'Dismiss'],
  'voiceTts.retry': ['重试', 'Retry'],
  'voiceTts.openSettings': ['打开语音设置', 'Voice settings'],
  'voiceTts.speed': ['切换播报倍速', 'Change playback speed'],
  'voiceTts.speedCurrent': ['播报倍速 {{speed}}', 'Playback speed {{speed}}'],
  'voiceTts.speedOption': ['{{speed}}×', '{{speed}}×'],
  'voiceTts.chunkProgress': ['{{current}} / {{total}}', '{{current}} / {{total}}'],
  'voiceTts.loadingChunk': ['合成中', 'Synthesizing'],
  'voiceTts.statusPlaying': ['播报中', 'Playing'],
  'voiceTts.statusPaused': ['已暂停', 'Paused'],
  'voiceTts.statusBlocked': ['已拦截', 'Blocked'],
  'voiceTts.statusError': ['播报失败', 'Playback failed'],
  'voiceTts.autoPlayBlocked': [
    '浏览器阻止了自动播放，点击播放',
    'Browser blocked autoplay, press play',
  ],
  'voiceTts.autoMuteOn': [
    '已临时静音自动播报（点击恢复）',
    'Auto-playback muted (click to unmute)',
  ],
  'voiceTts.autoMuteOff': ['临时静音自动播报', 'Mute auto-playback for this session'],
  'voiceTts.codeBlockAnnouncement': ['此处包含一段代码。', 'Contains a code block.'],
  'voiceTts.playbackFailed': [
    '语音播报失败，请检查「设置 → 语音」配置。',
    'Speech playback failed. Check Settings → Voice.',
  ],
  'voiceTts.errorNetwork': ['网络不可用', 'Network unavailable'],
  'voiceTts.errorTimeout': ['语音合成超时', 'Speech synthesis timed out'],
  'voiceTts.errorConfigMissing': ['当前引擎未配置密钥', 'Voice engine credentials not configured'],
  'voiceTts.errorUnauthorized': [
    '语音服务鉴权失败，请检查密钥',
    'Authentication failed; check your API key',
  ],
  'voiceTts.errorRateLimited': ['请求过于频繁，请稍后重试', 'Rate limited; try again shortly'],
  'voiceTts.errorUnsupportedAudio': ['音频格式不受支持', 'Audio format is not supported'],
  'voiceTts.errorEmptyAudio': ['未收到有效音频数据', 'No playable audio was returned'],
  'voiceTts.errorService': ['语音服务暂时不可用', 'Speech service temporarily unavailable'],
  'voiceTts.errorUnknown': ['请稍后重试或检查语音设置', 'Try again or check voice settings'],
  'voiceTts.progressLabel': ['语音播报进度', 'Speech playback progress'],
  'voiceTts.progressChunkValueText': [
    '第 {{current}} / {{total}} 段',
    'Part {{current}} of {{total}}',
  ],
  'voiceTts.announceStarted': ['开始语音播报', 'Voice playback started'],
  'voiceTts.announcePaused': ['已暂停语音播报', 'Voice playback paused'],
  'voiceTts.announceResumed': ['已继续语音播报', 'Voice playback resumed'],
  'voiceTts.announceEnded': ['语音播报已结束', 'Voice playback ended'],
  'voiceTts.miniBarLabel': ['语音播报控制条', 'Voice playback controls'],
} as const;
