import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  RotateCcw,
  Square,
  Upload,
  Video,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { extractVideoMetadataAndThumbnail } from '../../services/videoDiary.service';
import type { CreateVideoEntryInput, VideoEntryCategory } from '../../types';

interface VideoRecorderModalProps {
  year: number;
  month: number;
  monthName: string;
  initialCategory: VideoEntryCategory;
  onClose: () => void;
  onSave: (input: CreateVideoEntryInput) => Promise<void>;
}

const BEGINNING_IDEAS = [
  'What is on your mind as this month begins?',
  'What are your hopes, goals, or feelings right now?',
  'What would make this month feel meaningful to you?',
];

const END_IDEAS = [
  'What did you accomplish or learn this month?',
  'What unexpected things happened or changed?',
  'Are you happy with your progress, and what wants attention next month?',
];

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function chooseSupportedVideoMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function defaultDateForMonth(year: number, month: number, category: VideoEntryCategory): string {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return `${year}-${String(month).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  if (category === 'beginning') {
    return `${year}-${String(month).padStart(2, '0')}-01`;
  }
  const lastDay = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function VideoRecorderModal({
  year,
  month,
  monthName,
  initialCategory,
  onClose,
  onSave,
}: VideoRecorderModalProps) {
  const [category, setCategory] = useState<VideoEntryCategory>(initialCategory);
  const [mode, setMode] = useState<'record' | 'upload'>('record');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [recordedDate, setRecordedDate] = useState(() =>
    defaultDateForMonth(year, month, initialCategory)
  );

  // Selected / recorded media state
  const [selectedFile, setSelectedFile] = useState<Blob | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('video-diary.mp4');
  const [selectedMime, setSelectedMime] = useState('video/mp4');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number | null>(null);
  const [thumbnailData, setThumbnailData] = useState<string | null>(null);

  // Live camera state
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [cameraError, setCameraError] = useState('');
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const stopCameraTracks = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      stopCameraTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearPreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    setDurationSec(null);
    setThumbnailData(null);
    setSubmitError('');
  };

  const startCameraPreview = async () => {
    setCameraError('');
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setCameraError(
        'Direct camera recording is unavailable in this browser/WebView. Use "Upload Video" to select or record using your device camera.'
      );
      return;
    }

    stopCameraTracks();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: true,
      });
      streamRef.current = stream;
      setCameraReady(true);
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        liveVideoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError(
        'Could not access camera or microphone. Allow camera permission or switch to "Upload Video".'
      );
    }
  };

  const startRecording = async () => {
    clearPreview();
    if (!streamRef.current) {
      await startCameraPreview();
    }
    const stream = streamRef.current;
    if (!stream) return;

    chunksRef.current = [];
    setElapsedSec(0);
    const mime = chooseSupportedVideoMime();
    const options: MediaRecorderOptions = {};
    if (mime) options.mimeType = mime;
    options.videoBitsPerSecond = 2_500_000;

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, options);
    } catch {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    }
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };

    const startedAt = Date.now();
    recorder.onstop = async () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecording(false);
      stopCameraTracks();

      const recordedMime = recorder.mimeType || mime || 'video/webm';
      const blob = new Blob(chunksRef.current, { type: recordedMime });
      const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const ext = recordedMime.includes('mp4') ? 'mp4' : 'webm';
      const objUrl = URL.createObjectURL(blob);

      setSelectedFile(blob);
      setSelectedMime(recordedMime);
      setSelectedFileName(`diary-${category}-${recordedDate}.${ext}`);
      setPreviewUrl(objUrl);

      const meta = await extractVideoMetadataAndThumbnail(blob);
      setDurationSec(meta.durationSeconds || elapsed);
      setThumbnailData(meta.thumbnailData);
    };

    recorder.start(500);
    setRecording(true);
    timerRef.current = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - startedAt) / 1000));
    }, 500);
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCameraTracks();
    clearPreview();

    const objUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setSelectedFileName(file.name);
    setSelectedMime(file.type || 'video/mp4');
    setPreviewUrl(objUrl);

    const meta = await extractVideoMetadataAndThumbnail(file);
    setDurationSec(meta.durationSeconds);
    setThumbnailData(meta.thumbnailData);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setSubmitError('Please record or upload a video first.');
      return;
    }

    setSaving(true);
    setSubmitError('');
    try {
      const parts = recordedDate.split('-').map(Number);
      const entryYear = parts.length === 3 && parts[0] > 1999 ? parts[0] : year;
      const entryMonth =
        parts.length === 3 && parts[1] >= 1 && parts[1] <= 12 ? parts[1] : month;

      await onSave({
        entry_year: entryYear,
        entry_month: entryMonth,
        category,
        title,
        description,
        recorded_date: recordedDate,
        file: selectedFile,
        fileName: selectedFileName,
        mimeType: selectedMime,
        durationSeconds: durationSec,
        thumbnailData,
      });
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save video.');
    } finally {
      setSaving(false);
    }
  };

  const ideas = category === 'beginning' ? BEGINNING_IDEAS : END_IDEAS;

  return (
    <Modal title={`${monthName} ${year} · Video Entry`} onClose={onClose}>
      <form className="vd-modal-form" onSubmit={handleSubmit}>
        {/* Beginning vs End Category Picker */}
        <div className="form-group">
          <label className="form-label">Check-in Moment</label>
          <div className="vd-cat-switch">
            <button
              type="button"
              className={`vd-cat-btn vd-cat-beginning${category === 'beginning' ? ' active' : ''}`}
              onClick={() => setCategory('beginning')}
            >
              Beginning of Month
            </button>
            <button
              type="button"
              className={`vd-cat-btn vd-cat-end${category === 'end' ? ' active' : ''}`}
              onClick={() => setCategory('end')}
            >
              End of Month
            </button>
          </div>
        </div>

        {/* Judgement-Free Speaking Ideas */}
        <div className="vd-gentle-prompts">
          <span className="vd-gentle-prompts-title">
            Speak freely — no perfection needed:
          </span>
          <ul>
            {ideas.map((prompt) => (
              <li key={prompt}>{prompt}</li>
            ))}
          </ul>
        </div>

        {/* Record vs Upload Switch */}
        <div className="vd-mode-switch">
          <button
            type="button"
            className={`vd-mode-btn${mode === 'record' ? ' active' : ''}`}
            onClick={() => {
              setMode('record');
              if (!selectedFile) startCameraPreview();
            }}
          >
            <Camera size={15} /> Record Video
          </button>
          <button
            type="button"
            className={`vd-mode-btn${mode === 'upload' ? ' active' : ''}`}
            onClick={() => {
              stopCameraTracks();
              setMode('upload');
            }}
          >
            <Upload size={15} /> Upload MP4 / MOV
          </button>
        </div>

        {/* Camera / Upload / Preview Stage */}
        {previewUrl ? (
          <div className="vd-preview-stage">
            <video src={previewUrl} controls playsInline className="vd-preview-video" />
            <div className="vd-preview-meta-row">
              <span>
                {durationSec ? `Duration: ${formatDuration(durationSec)}` : selectedFileName}
              </span>
              <button
                type="button"
                className="vd-reselect-btn"
                onClick={() => {
                  clearPreview();
                  if (mode === 'record') startCameraPreview();
                }}
              >
                <RotateCcw size={13} /> Replace video
              </button>
            </div>
          </div>
        ) : mode === 'record' ? (
          <div className="vd-camera-stage">
            {cameraError && (
              <div className="vd-inline-alert">
                <AlertCircle size={15} />
                <span>{cameraError}</span>
              </div>
            )}

            <div className="vd-camera-viewport">
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                className="vd-live-feed"
              />
              {!cameraReady && !cameraError && (
                <div className="vd-camera-overlay">
                  <Video size={26} />
                  <span>Ready whenever you are</span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={startCameraPreview}
                  >
                    Turn on camera
                  </button>
                </div>
              )}
              {recording && (
                <div className="vd-rec-pill" aria-live="polite">
                  <span className="vd-rec-dot" /> REC {formatDuration(elapsedSec)}
                </div>
              )}
            </div>

            <div className="vd-camera-controls">
              {!recording ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={startRecording}
                >
                  <Camera size={15} /> Start Recording
                </button>
              ) : (
                <button
                  type="button"
                  className="btn vd-stop-btn"
                  onClick={stopRecording}
                >
                  <Square size={14} /> Stop Recording
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="vd-upload-stage">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/*"
              onChange={handleFilePicked}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              className="vd-upload-dropzone"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={22} />
              <strong>Choose video from device</strong>
              <span>Supports MP4, MOV, WebM — original quality preserved</span>
            </button>
          </div>
        )}

        {/* Optional Details */}
        <div className="vd-fields-grid">
          <div className="form-group">
            <label className="form-label" htmlFor="vd-title">
              Title (optional)
            </label>
            <input
              id="vd-title"
              type="text"
              className="form-input"
              placeholder={
                category === 'beginning'
                  ? 'e.g. Starting fresh with calm focus'
                  : 'e.g. Reflecting on a full month'
              }
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="vd-date">
              Date
            </label>
            <input
              id="vd-date"
              type="date"
              className="form-input"
              value={recordedDate}
              onChange={(e) => setRecordedDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="vd-desc">
            Short description or note (optional)
          </label>
          <textarea
            id="vd-desc"
            className="form-textarea"
            rows={2}
            placeholder="Anything you want future-you to remember about this moment…"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {submitError && (
          <div className="vd-inline-alert">
            <AlertCircle size={15} />
            <span>{submitError}</span>
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || recording || !selectedFile}
          >
            {saving ? (
              <>
                <Loader2 size={15} className="animate-spin" /> Saving privately…
              </>
            ) : (
              'Save Video Entry'
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
