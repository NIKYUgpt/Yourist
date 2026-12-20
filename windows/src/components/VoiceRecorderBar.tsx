import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Trash2 } from 'lucide-react';
import type { MediaAttachment } from '../types/api';
import { formatDuration } from '../utils/date';

interface VoiceRecorderBarProps {
  useMock: boolean;
  onFinish: (audio: MediaAttachment) => void;
  onCancel: () => void;
  onError: (msg: string) => void;
}

const MAX_SECONDS = 300;
const BASE_BARS = [8, 16, 22, 12, 24, 18, 10, 20, 14, 22, 11, 17, 13, 21];

function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

export function VoiceRecorderBar({ useMock, onFinish, onCancel, onError }: VoiceRecorderBarProps) {
  const [seconds, setSeconds] = useState(0);
  const [pulseTick, setPulseTick] = useState(0);
  const [ready, setReady] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const secondsRef = useRef(0);
  const cancelledRef = useRef(false);

  useEffect(() => {
    secondsRef.current = seconds;
  }, [seconds]);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (useMock) {
        if (mounted) setReady(true);
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        onError('Запись голоса не поддерживается в этом браузере.');
        onCancel();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mounted) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const mime = pickMimeType();
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        chunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        rec.onstop = () => {
          stopTracks();
          if (cancelledRef.current) return;
          const finalMime = rec.mimeType || mime || 'audio/webm';
          const ext = finalMime.includes('ogg') ? 'ogg' : finalMime.includes('mp4') ? 'm4a' : 'webm';
          const blob = new Blob(chunksRef.current, { type: finalMime });
          if (blob.size === 0) {
            onError('Запись получилась пустой. Проверьте микрофон.');
            onCancel();
            return;
          }
          const uri = URL.createObjectURL(blob);
          onFinish({
            uri,
            blob,
            name: `voice-${Date.now()}.${ext}`,
            mimeType: finalMime,
            sizeBytes: blob.size,
            durationSec: Math.max(1, secondsRef.current),
          });
        };
        recorderRef.current = rec;
        rec.start(250);
        setReady(true);
      } catch (err) {
        stopTracks();
        if (mounted) {
          onError(
            err instanceof Error
              ? `Нет доступа к микрофону: ${err.message}`
              : 'Нет доступа к микрофону. Разрешите запись в браузере.',
          );
          onCancel();
        }
      }
    })();

    return () => {
      mounted = false;
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      stopTracks();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    const secId = setInterval(() => {
      setSeconds((prev) => {
        if (prev + 1 >= MAX_SECONDS) {
          handleSend();
          return prev;
        }
        return prev + 1;
      });
    }, 1000);
    const waveId = setInterval(() => setPulseTick((t) => t + 1), 220);
    return () => {
      clearInterval(secId);
      clearInterval(waveId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const handleCancel = () => {
    cancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    stopTracks();
    onCancel();
  };

  const handleSend = () => {
    if (useMock) {
      cancelledRef.current = true;
      onFinish({
        uri: 'mock://voice-question.webm',
        name: `voice-${Date.now()}.webm`,
        mimeType: 'audio/webm',
        durationSec: Math.max(1, secondsRef.current),
      });
      return;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      cancelledRef.current = false;
      recorderRef.current.stop();
    }
  };

  return (
    <div className="recorder-bar">
      <button type="button" className="icon-btn" onClick={handleCancel} title="Отменить запись">
        <Trash2 size={17} color="var(--text-muted)" />
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 68 }}>
        <div className="rec-dot" />
        <strong style={{ fontVariantNumeric: 'tabular-nums', fontSize: 14 }}>
          {formatDuration(seconds)}
        </strong>
      </div>

      <div className="wave-row">
        {BASE_BARS.map((base, idx) => {
          const mod = ((pulseTick + idx * 3) % 5) * 2.5;
          const h = Math.max(5, Math.min(22, base - 4 + mod));
          return <div key={idx} className="wave-bar" style={{ height: h }} />;
        })}
      </div>

      <button type="button" className="send-btn" onClick={handleSend} title="Остановить и отправить">
        <ArrowUp size={19} />
      </button>
    </div>
  );
}
