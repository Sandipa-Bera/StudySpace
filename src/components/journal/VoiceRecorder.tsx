import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, RotateCcw, AlertCircle } from 'lucide-react';
import {
  deleteMediaBlob,
  getMediaBlob,
  saveMediaBlob,
} from '../../services/journalMedia.db';
import type { JournalVoiceRecording } from '../../types';

function formatAudioTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface CuteAudioPlayerProps {
  recording: JournalVoiceRecording;
  editable?: boolean;
  onDelete?: () => void;
  onReRecord?: () => void;
}

export function CuteAudioPlayer({
  recording,
  editable = false,
  onDelete,
  onReRecord,
}: CuteAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [blobAudioUrl, setBlobAudioUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(recording.durationSeconds || 0);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (recording.url || !recording.storageKey) return;

    let active = true;
    let objUrl: string | null = null;

    getMediaBlob(recording.storageKey)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setLoadError('Voice recording file was not found on this device.');
          return;
        }
        objUrl = URL.createObjectURL(blob);
        setBlobAudioUrl(objUrl);
        setLoadError('');
      })
      .catch(() => {
        if (active) setLoadError('Could not load voice recording.');
      });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [recording.id, recording.url, recording.storageKey]);

  const audioUrl = recording.url || blobAudioUrl;

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setLoadError('Unable to play this audio format in your browser.');
      }
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    if (audioRef.current && !Number.isNaN(val)) {
      audioRef.current.currentTime = val;
      setCurrentTime(val);
    }
  };

  const totalDur = duration > 0 ? duration : recording.durationSeconds || 1;
  const pct = Math.min(100, Math.round((currentTime / totalDur) * 100));

  return (
    <div className="kj-cassette-player">
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
        />
      )}

      <div className="kj-cassette-top">
        <div className="kj-cassette-badge">🎙️ Voice Note</div>
        <span className="kj-cassette-time">
          {formatAudioTime(currentTime)} / {formatAudioTime(duration || recording.durationSeconds)}
        </span>
      </div>

      {loadError ? (
        <div className="kj-voice-error">
          <AlertCircle size={15} />
          <span>{loadError}</span>
        </div>
      ) : (
        <div className="kj-cassette-controls">
          <button
            type="button"
            className="kj-play-circle-btn"
            onClick={togglePlay}
            disabled={!audioUrl}
            aria-label={playing ? 'Pause voice recording' : 'Play voice recording'}
          >
            {playing ? <Pause size={16} /> : <Play size={16} style={{ marginLeft: 2 }} />}
          </button>

          <div className="kj-waveform-wrap">
            <div className="kj-waveform-track">
              <div className="kj-waveform-fill" style={{ width: `${pct}%` }} />
            </div>
            <input
              type="range"
              min={0}
              max={totalDur}
              step={0.1}
              value={Math.min(currentTime, totalDur)}
              onChange={handleSeek}
              className="kj-audio-scrubber"
              aria-label="Seek voice recording"
            />
          </div>
        </div>
      )}

      {editable && (
        <div className="kj-cassette-actions">
          {onReRecord && (
            <button type="button" className="kj-mini-action-btn" onClick={onReRecord}>
              <RotateCcw size={13} /> Record Again
            </button>
          )}
          {onDelete && (
            <button type="button" className="kj-mini-action-btn danger" onClick={onDelete}>
              <Trash2 size={13} /> Delete Voice Note
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface VoiceRecorderProps {
  recording: JournalVoiceRecording | null;
  onChange: (next: JournalVoiceRecording | null) => void;
}

export function VoiceRecorder({ recording, onChange }: VoiceRecorderProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTsRef = useRef<number>(0);

  const cleanupStream = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      cleanupStream();
    };
  }, []);

  const pickSupportedMimeType = (): string => {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/ogg',
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return '';
  };

  const startRecording = async () => {
    setErrorMsg('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg(
        'Voice recording is not supported in this browser or requires a secure (HTTPS / localhost) connection.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = pickSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const finalDuration = Math.max(
          1,
          Math.round((Date.now() - startTsRef.current) / 1000)
        );
        const finalType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalType });
        cleanupStream();
        setIsRecording(false);

        if (blob.size === 0) {
          setErrorMsg('No audio was captured. Please try recording again.');
          return;
        }

        try {
          if (recording?.storageKey) {
            await deleteMediaBlob(recording.storageKey);
          }
          const id = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const storageKey = `blob_${id}`;
          await saveMediaBlob(storageKey, blob);

          onChange({
            id,
            mimeType: finalType,
            durationSeconds: finalDuration,
            storageKey,
            createdAt: new Date().toISOString(),
          });
        } catch (err) {
          console.error('[VoiceRecorder] save blob failed:', err);
          setErrorMsg('Could not save the voice recording locally.');
        }
      };

      recorder.onerror = () => {
        cleanupStream();
        setIsRecording(false);
        setErrorMsg('An error occurred while recording audio. Please try again.');
      };

      startTsRef.current = Date.now();
      setElapsedSeconds(0);
      recorder.start(250);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startTsRef.current) / 1000));
      }, 250);
    } catch (err: unknown) {
      cleanupStream();
      setIsRecording(false);
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          'Microphone permission was denied. Please allow microphone access in your browser settings and try again.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setErrorMsg('No microphone was detected on your device.');
      } else if (name === 'NotReadableError') {
        setErrorMsg('Your microphone is currently being used by another app.');
      } else {
        setErrorMsg('Could not start voice recording. Check microphone permissions and try again.');
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleDelete = async () => {
    if (recording?.storageKey) {
      await deleteMediaBlob(recording.storageKey);
    }
    onChange(null);
  };

  const handleReRecord = async () => {
    await startRecording();
  };

  return (
    <div className="kj-voice-box">
      {errorMsg && (
        <div className="kj-voice-error" role="alert">
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      {isRecording ? (
        <div className="kj-recording-live">
          <div className="kj-rec-left">
            <span className="kj-rec-pulse" />
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#9F1239' }}>
                Recording your voice…
              </div>
              <div style={{ fontSize: '0.78rem', color: '#BE123C' }}>
                {formatAudioTime(elapsedSeconds)}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="kj-stop-rec-btn"
            onClick={stopRecording}
          >
            <Square size={14} fill="currentColor" />
            <span>Stop & Save</span>
          </button>
        </div>
      ) : recording ? (
        <CuteAudioPlayer
          recording={recording}
          editable
          onDelete={handleDelete}
          onReRecord={handleReRecord}
        />
      ) : (
        <div className="kj-voice-idle">
          <div style={{ fontSize: '0.85rem', color: '#7D6373' }}>
            Record a little voice memo about today — thoughts, giggles, or late-night feelings 🎙️
          </div>
          <button
            type="button"
            className="kj-start-rec-btn"
            onClick={startRecording}
          >
            <Mic size={16} />
            <span>Start Voice Recording</span>
          </button>
        </div>
      )}
    </div>
  );
}
