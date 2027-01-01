import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Film, Loader2, Upload } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { extractVideoThumbnailAndDuration } from '../../services/videoJournal.service';
import type { AddVideoJournalInput } from '../../types';

interface AddVideoModalProps {
  defaultDate: string;
  onClose: () => void;
  onSave: (input: AddVideoJournalInput) => Promise<void>;
}

function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function AddVideoModal({ defaultDate, onClose, onSave }: AddVideoModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [entryDate, setEntryDate] = useState(defaultDate);
  const [durationSeconds, setDurationSeconds] = useState<number | null>(null);
  const [thumbnailBlob, setThumbnailBlob] = useState<Blob | null>(null);
  const [thumbnailPreviewUrl, setThumbnailPreviewUrl] = useState<string | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [extractingThumb, setExtractingThumb] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;

    setError('');
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setFile(picked);
    setVideoPreviewUrl(URL.createObjectURL(picked));
    setThumbnailBlob(null);
    setThumbnailPreviewUrl(null);
    setExtractingThumb(true);

    // Default title suggestion from filename only if user hasn't typed a title yet
    if (!title.trim()) {
      const cleanedName = picked.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      if (cleanedName && !/^(vid|pxl|img|mov|video)[ _-]?\d+/i.test(cleanedName)) {
        setTitle(cleanedName);
      }
    }

    try {
      const meta = await extractVideoThumbnailAndDuration(picked);
      setDurationSeconds(meta.durationSeconds);
      setThumbnailBlob(meta.thumbnailBlob);
      setThumbnailPreviewUrl(meta.thumbnailPreviewUrl);
    } finally {
      setExtractingThumb(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please choose a video from your device.');
      return;
    }
    if (!title.trim()) {
      setError('Please enter a title for your video.');
      return;
    }
    if (!entryDate) {
      setError('Please select a date.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave({
        title: title.trim(),
        entry_date: entryDate,
        file,
        fileName: file.name,
        mimeType: file.type || 'video/mp4',
        durationSeconds,
        thumbnailBlob,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload video.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Add Video to Journal" onClose={onClose}>
      <form className="vj-modal-form" onSubmit={handleSubmit}>
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-m4v,video/*"
          onChange={handleFileChange}
          style={{ display: 'none' }}
        />

        {!file ? (
          <button
            type="button"
            className="vj-upload-dropzone"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={22} />
            <strong>Choose video from device gallery</strong>
            <span>Supports MP4, MOV, WebM and standard phone videos</span>
          </button>
        ) : (
          <div className="vj-picked-preview">
            <div className="vj-picked-thumb-wrap">
              {thumbnailPreviewUrl ? (
                <img
                  src={thumbnailPreviewUrl}
                  alt="Video thumbnail preview"
                  className="vj-picked-thumb"
                />
              ) : videoPreviewUrl ? (
                <video
                  src={videoPreviewUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="vj-picked-thumb"
                />
              ) : (
                <div className="vj-picked-thumb-fallback">
                  <Film size={22} />
                </div>
              )}
              {extractingThumb && (
                <span className="vj-thumb-status">Creating thumbnail…</span>
              )}
              {!extractingThumb && durationSeconds && (
                <span className="vj-dur-pill">{formatDuration(durationSeconds)}</span>
              )}
            </div>

            <div className="vj-picked-meta">
              <span className="vj-picked-filename" title={file.name}>
                {file.name}
              </span>
              <button
                type="button"
                className="vj-change-file-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
              >
                Change video
              </button>
            </div>
          </div>
        )}

        <div className="form-group">
          <label className="form-label" htmlFor="vj-video-title">
            Title
          </label>
          <input
            id="vj-video-title"
            type="text"
            className="form-input"
            placeholder="e.g. Evening walk, College memories, Dinner with friends…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="vj-video-date">
            Date
          </label>
          <input
            id="vj-video-date"
            type="date"
            className="form-input"
            value={entryDate}
            onChange={(e) => setEntryDate(e.target.value)}
            required
          />
        </div>

        {error && (
          <div className="vj-inline-alert" role="alert">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || extractingThumb || !file}
          >
            {saving ? (
              <>
                <Loader2 size={15} className="animate-spin" /> Uploading…
              </>
            ) : (
              'Save Video'
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
