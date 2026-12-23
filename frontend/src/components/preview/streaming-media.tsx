/**
 * @file 为 URL 来源的音视频提供直接流式播放适配器，复用 FileVista 样式并支持 HTTP Range 拖拽定位。
 * @implementation 避免将大体积音视频整文件读入 ArrayBuffer，直接将受控 raw URL 绑定到原生媒体元素，并在加载失败时上报错误与展示降级视图。
 * @updated 2026-12-22T18:18:00-08:00
 */
import { useEffect, useState } from 'react';
import { Music } from 'lucide-react';
import { PreviewError, type FileInfo } from '@lamberl-lee/file-preview';
import { useUiTranslation } from '@/i18n';

interface StreamingMediaPreviewProps {
  readonly file: FileInfo;
  readonly reportError?: (error: PreviewError) => void;
}

export default function StreamingMediaPreview({ file, reportError }: StreamingMediaPreviewProps) {
  const { t } = useUiTranslation('inspector');
  const [failed, setFailed] = useState(false);
  const mediaUrl = file.source.kind === 'url' ? file.source.url : '';

  useEffect(() => {
    setFailed(false);
  }, [mediaUrl]);

  if (file.source.kind !== 'url') {
    return null;
  }

  const handleMediaError = () => {
    setFailed(true);
    reportError?.(
      new PreviewError('RENDER_FAILED', `Failed to load media: ${file.name}`, {
        fileName: file.name,
        details: { fileType: file.fileType },
      }),
    );
  };

  if (failed) {
    return (
      <div className="fv-fallback" role="alert">
        <p className="fv-fallback__title">{t('preview.mediaLoadFailed')}</p>
        <p className="fv-fallback__desc">{file.name}</p>
      </div>
    );
  }

  if (file.fileType === 'video') {
    return (
      <div className="fv-video">
        <video
          src={file.source.url}
          controls
          preload="metadata"
          className="fv-video__player"
          aria-label={file.name}
          onError={handleMediaError}
        />
      </div>
    );
  }

  return (
    <div className="fv-audio">
      <div className="fv-audio__icon-wrap" aria-hidden="true">
        <Music size={36} />
      </div>
      <div className="fv-audio__info">
        <p className="fv-audio__name">{file.name}</p>
        {file.type ? <p className="fv-audio__label">{file.type}</p> : null}
      </div>
      <audio
        src={file.source.url}
        controls
        preload="metadata"
        className="fv-audio__player"
        aria-label={file.name}
        onError={handleMediaError}
      />
    </div>
  );
}
