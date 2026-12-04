import { renderToStaticMarkup } from 'react-dom/server';
import { getKawaiiStickerById } from '../components/journal/StickerKit';
import { getMediaBlob } from '../services/journalMedia.db';
import { formatEntryDate } from './date';
import type { FriendLetter, JournalMediaItem } from '../types';

export interface RenderedLetterPage {
  dataUrl: string;
  fileName: string;
  width: number;
  height: number;
}

interface PaperPalette {
  backdrop: string;
  cardBg: string;
  border: string;
  dashed: string;
  tagText: string;
  addrLabel: string;
  addrText: string;
  titleText: string;
  bodyText: string;
  accentPillBg: string;
}

const PAPER_PALETTES: Record<NonNullable<FriendLetter['paper_style']>, PaperPalette> = {
  cream: {
    backdrop: '#F7F0E7',
    cardBg: '#FFFDF7',
    border: '#E9DAC9',
    dashed: 'rgba(160, 130, 140, 0.35)',
    tagText: '#8A6677',
    addrLabel: '#8D6A7B',
    addrText: '#543746',
    titleText: '#4D2E3E',
    bodyText: '#3D2934',
    accentPillBg: '#FDF1F6',
  },
  blush: {
    backdrop: '#F9EBF0',
    cardBg: '#FFF6F8',
    border: '#F2D2DD',
    dashed: 'rgba(195, 130, 155, 0.35)',
    tagText: '#8A5F72',
    addrLabel: '#8D6A7B',
    addrText: '#543746',
    titleText: '#4D2E3E',
    bodyText: '#3D2934',
    accentPillBg: '#FCE8EF',
  },
  lavender: {
    backdrop: '#EFEAF8',
    cardBg: '#F9F6FE',
    border: '#E1D5F5',
    dashed: 'rgba(145, 120, 190, 0.35)',
    tagText: '#6F5B91',
    addrLabel: '#786599',
    addrText: '#43345F',
    titleText: '#362752',
    bodyText: '#2F2543',
    accentPillBg: '#EFE9FB',
  },
  sage: {
    backdrop: '#EAF3EC',
    cardBg: '#F5FAF6',
    border: '#CDE4D1',
    dashed: 'rgba(105, 150, 118, 0.35)',
    tagText: '#55755C',
    addrLabel: '#5C7D63',
    addrText: '#2F4835',
    titleText: '#243C2A',
    bodyText: '#233327',
    accentPillBg: '#E7F4EA',
  },
};

const STICKER_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 28,
  md: 38,
  lg: 50,
};

const LOGICAL_WIDTH = 720;
const PIXEL_RATIO = 2;
const OUTER_PAD = 28;
const CARD_X = OUTER_PAD;
const CARD_WIDTH = LOGICAL_WIDTH - OUTER_PAD * 2;
const CARD_PAD_X = 44;
const CARD_PAD_TOP = 38;
const CARD_PAD_BOTTOM = 44;
const CONTENT_WIDTH = CARD_WIDTH - CARD_PAD_X * 2;
const MAX_PAGE_HEIGHT = 1720;
const FOOTER_HEIGHT = 36;

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string
): string[] {
  ctx.save();
  ctx.font = font;
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const rawPara of paragraphs) {
    if (rawPara.trim() === '' && rawPara.length === 0) {
      lines.push('');
      continue;
    }

    const words = rawPara.split(/(\s+)/);
    let currentLine = '';

    for (const token of words) {
      if (!token) continue;
      const candidate = currentLine + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine.trimEnd()) {
        lines.push(currentLine.trimEnd());
        currentLine = token.trimStart();
      } else {
        currentLine = token;
      }

      // Break extraordinarily long unbroken tokens (e.g. URLs) cleanly by character
      while (currentLine && ctx.measureText(currentLine).width > maxWidth) {
        const chars = Array.from(currentLine);
        let sliceLen = chars.length - 1;
        while (
          sliceLen > 1 &&
          ctx.measureText(chars.slice(0, sliceLen).join('')).width > maxWidth
        ) {
          sliceLen -= 1;
        }
        lines.push(chars.slice(0, sliceLen).join(''));
        currentLine = chars.slice(sliceLen).join('');
      }
    }

    lines.push(currentLine.trimEnd());
  }

  ctx.restore();
  return lines;
}

function loadImageElement(src: string, crossOrigin?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function resolvePhotoImages(
  photos: JournalMediaItem[]
): Promise<Array<{ img: HTMLImageElement; cleanupUrl?: string }>> {
  const results: Array<{ img: HTMLImageElement; cleanupUrl?: string }> = [];

  for (const item of photos) {
    let loaded: HTMLImageElement | null = null;
    let cleanupUrl: string | undefined;

    if (item.storageKey) {
      const blob = await getMediaBlob(item.storageKey);
      if (blob) {
        cleanupUrl = URL.createObjectURL(blob);
        loaded = await loadImageElement(cleanupUrl);
        if (!loaded) {
          URL.revokeObjectURL(cleanupUrl);
          cleanupUrl = undefined;
        }
      }
    }

    if (!loaded && item.url) {
      loaded = await loadImageElement(item.url, 'anonymous');
    }

    if (loaded) {
      results.push({ img: loaded, cleanupUrl });
    }
  }

  return results;
}

async function resolveStickerImages(
  stickers: FriendLetter['stickers']
): Promise<
  Array<{
    img: HTMLImageElement;
    xPct: number;
    yPct: number;
    size: number;
  }>
> {
  const rendered: Array<{
    img: HTMLImageElement;
    xPct: number;
    yPct: number;
    size: number;
  }> = [];

  for (const placement of stickers || []) {
    const def = getKawaiiStickerById(placement.stickerId);
    if (!def) continue;
    const size = STICKER_PX[placement.size] || 38;
    let svgMarkup = renderToStaticMarkup(def.render(size));
    if (!svgMarkup.includes('xmlns=')) {
      svgMarkup = svgMarkup.replace(
        '<svg',
        '<svg xmlns="http://www.w3.org/2000/svg"'
      );
    }
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    const img = await loadImageElement(encoded);
    if (img) {
      rendered.push({
        img,
        xPct: placement.x,
        yPct: placement.y,
        size,
      });
    }
  }

  return rendered;
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'friend-letter';
}

interface PhotoBlock {
  images: HTMLImageElement[];
  colWidth: number;
  heights: number[];
  rowHeight: number;
  gap: number;
}

interface PageContentSlice {
  includeHeader: boolean;
  bodyLines: string[];
  photoBlocks: PhotoBlock[];
  totalCardHeight: number;
}

export async function renderFriendLetterImages(
  letter: FriendLetter
): Promise<{
  pages: RenderedLetterPage[];
  baseName: string;
}> {
  if (typeof document === 'undefined') {
    throw new Error('Image rendering is only supported in a browser context.');
  }

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const palette = PAPER_PALETTES[letter.paper_style || 'cream'] || PAPER_PALETTES.cream;
  const loadedPhotos = await resolvePhotoImages(letter.photos || []);
  const loadedStickers = await resolveStickerImages(letter.stickers || []);

  try {
    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    if (!mCtx) {
      throw new Error('Could not initialize canvas context.');
    }

    const titleFont = '700 26px "Lora", Georgia, serif';
    const bodyFont = '400 17px "Inter", "Segoe UI", sans-serif';
    const addressFont = '400 17px "Lora", Georgia, serif';
    const tagFont = '700 13px "Quicksand", "Segoe UI", sans-serif';

    const titleLines = letter.title
      ? wrapTextLines(mCtx, letter.title, CONTENT_WIDTH, titleFont)
      : [];
    const bodyLinesAll = wrapTextLines(mCtx, letter.content || '', CONTENT_WIDTH, bodyFont);

    const hasStickers = loadedStickers.length > 0;
    const stickerStripHeight = hasStickers ? 108 : 0;

    // Address lines height estimate
    const recipientText = `To: ${letter.recipient || 'Friend'}`;
    const senderText = letter.sender ? `From: ${letter.sender}` : '';
    const recipientLines = wrapTextLines(mCtx, recipientText, CONTENT_WIDTH, addressFont);
    const senderLines = senderText
      ? wrapTextLines(mCtx, senderText, CONTENT_WIDTH, addressFont)
      : [];

    const topBarHeight = 36;
    const stickerBlockSpace = hasStickers ? stickerStripHeight + 20 : 0;
    const addressBlockHeight =
      (recipientLines.length + senderLines.length) * 26 + 14;
    const titleBlockHeight = titleLines.length > 0 ? titleLines.length * 35 + 14 : 0;
    const headerTotalHeight =
      CARD_PAD_TOP +
      topBarHeight +
      stickerBlockSpace +
      addressBlockHeight +
      titleBlockHeight;

    const lineHeight = 29;

    // Group photos into rows (1 or 2 per row preserving natural aspect ratios)
    const photoBlocks: PhotoBlock[] = [];
    const photoGap = 16;
    if (loadedPhotos.length === 1) {
      const p = loadedPhotos[0].img;
      const maxW = Math.min(CONTENT_WIDTH, 420);
      const ratio = p.naturalHeight > 0 && p.naturalWidth > 0 ? p.naturalHeight / p.naturalWidth : 0.75;
      const drawH = Math.min(360, Math.round(maxW * ratio));
      photoBlocks.push({
        images: [p],
        colWidth: maxW,
        heights: [drawH],
        rowHeight: drawH + 16,
        gap: photoGap,
      });
    } else if (loadedPhotos.length > 1) {
      const colW = Math.floor((CONTENT_WIDTH - photoGap) / 2);
      for (let i = 0; i < loadedPhotos.length; i += 2) {
        const pair = loadedPhotos.slice(i, i + 2).map((x) => x.img);
        const heights = pair.map((img) => {
          const ratio =
            img.naturalHeight > 0 && img.naturalWidth > 0
              ? img.naturalHeight / img.naturalWidth
              : 1;
          return Math.min(300, Math.max(120, Math.round(colW * ratio)));
        });
        photoBlocks.push({
          images: pair,
          colWidth: colW,
          heights,
          rowHeight: Math.max(...heights) + 16,
          gap: photoGap,
        });
      }
    }

    // Paginate cleanly across one or multiple crisp cards
    const maxBodyY = MAX_PAGE_HEIGHT - OUTER_PAD * 2 - CARD_PAD_BOTTOM - FOOTER_HEIGHT;
    const pagesPlan: PageContentSlice[] = [];

    let lineIdx = 0;
    let photoIdx = 0;
    let isFirstPage = true;

    while (
      isFirstPage ||
      lineIdx < bodyLinesAll.length ||
      photoIdx < photoBlocks.length
    ) {
      const startY = isFirstPage ? headerTotalHeight : CARD_PAD_TOP + topBarHeight;
      let cursorY = startY;
      const pageLines: string[] = [];
      const pagePhotos: PhotoBlock[] = [];

      while (lineIdx < bodyLinesAll.length && cursorY + lineHeight <= maxBodyY) {
        pageLines.push(bodyLinesAll[lineIdx]);
        cursorY += lineHeight;
        lineIdx += 1;
      }

      if (lineIdx >= bodyLinesAll.length && photoIdx < photoBlocks.length) {
        if (pageLines.length > 0) {
          cursorY += 18;
        }
        while (
          photoIdx < photoBlocks.length &&
          cursorY + photoBlocks[photoIdx].rowHeight <= maxBodyY
        ) {
          pagePhotos.push(photoBlocks[photoIdx]);
          cursorY += photoBlocks[photoIdx].rowHeight + 14;
          photoIdx += 1;
        }
      }

      // Guarantee forward progress if a single photo block somehow exceeded an empty page
      if (
        !isFirstPage &&
        pageLines.length === 0 &&
        pagePhotos.length === 0 &&
        photoIdx < photoBlocks.length
      ) {
        pagePhotos.push(photoBlocks[photoIdx]);
        cursorY += photoBlocks[photoIdx].rowHeight + 14;
        photoIdx += 1;
      }

      const rawCardHeight = cursorY + FOOTER_HEIGHT + CARD_PAD_BOTTOM;
      const minCardHeight = isFirstPage ? 420 : 320;
      pagesPlan.push({
        includeHeader: isFirstPage,
        bodyLines: pageLines,
        photoBlocks: pagePhotos,
        totalCardHeight: Math.max(minCardHeight, rawCardHeight),
      });

      isFirstPage = false;
      if (lineIdx >= bodyLinesAll.length && photoIdx >= photoBlocks.length) {
        break;
      }
    }

    const totalPages = pagesPlan.length;
    const dateStamp = formatEntryDate(
      (letter.updated_at || letter.created_at || '').slice(0, 10)
    );
    const baseName = sanitizeFileName(
      letter.title || `letter-to-${letter.recipient || 'friend'}`
    );

    const outputs: RenderedLetterPage[] = [];

    for (let pageIdx = 0; pageIdx < pagesPlan.length; pageIdx += 1) {
      const slice = pagesPlan[pageIdx];
      const logicalHeight = slice.totalCardHeight + OUTER_PAD * 2;

      const canvas = document.createElement('canvas');
      canvas.width = LOGICAL_WIDTH * PIXEL_RATIO;
      canvas.height = logicalHeight * PIXEL_RATIO;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize render canvas.');
      }

      ctx.scale(PIXEL_RATIO, PIXEL_RATIO);

      // Soft stationery backdrop
      ctx.fillStyle = palette.backdrop;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, logicalHeight);

      // Stationery card with shadow
      ctx.save();
      ctx.shadowColor = 'rgba(135, 105, 118, 0.16)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundRectPath(ctx, CARD_X, OUTER_PAD, CARD_WIDTH, slice.totalCardHeight, 20);
      ctx.fillStyle = palette.cardBg;
      ctx.fill();
      ctx.restore();

      roundRectPath(ctx, CARD_X, OUTER_PAD, CARD_WIDTH, slice.totalCardHeight, 20);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = palette.border;
      ctx.stroke();

      const innerX = CARD_X + CARD_PAD_X;
      let y = OUTER_PAD + CARD_PAD_TOP;

      // Top dashed stationery rule & header label
      ctx.font = tagFont;
      ctx.fillStyle = palette.tagText;
      ctx.textBaseline = 'middle';
      ctx.fillText('Letter to a Friend', innerX, y + 8);

      if (dateStamp) {
        const w = ctx.measureText(dateStamp).width;
        ctx.fillText(dateStamp, innerX + CONTENT_WIDTH - w, y + 8);
      }

      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = palette.dashed;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(innerX, y + 26);
      ctx.lineTo(innerX + CONTENT_WIDTH, y + 26);
      ctx.stroke();
      ctx.restore();

      y += topBarHeight;

      if (slice.includeHeader) {
        // Stickers decorative strip
        if (hasStickers) {
          const grad = ctx.createLinearGradient(
            innerX,
            y,
            innerX + CONTENT_WIDTH,
            y + stickerStripHeight
          );
          grad.addColorStop(0, '#FFF9FB');
          grad.addColorStop(0.5, '#FFFDF5');
          grad.addColorStop(1, '#F4FAFF');

          roundRectPath(ctx, innerX, y, CONTENT_WIDTH, stickerStripHeight, 14);
          ctx.fillStyle = grad;
          ctx.fill();

          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = '#F0D2DF';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.restore();

          ctx.save();
          roundRectPath(ctx, innerX, y, CONTENT_WIDTH, stickerStripHeight, 14);
          ctx.clip();
          for (const st of loadedStickers) {
            const rawX = innerX + (st.xPct / 100) * CONTENT_WIDTH;
            const rawY = y + (st.yPct / 100) * stickerStripHeight;
            const clampedX = Math.max(
              innerX + 6,
              Math.min(innerX + CONTENT_WIDTH - st.size - 6, rawX)
            );
            const clampedY = Math.max(
              y + 6,
              Math.min(y + stickerStripHeight - st.size - 6, rawY)
            );
            ctx.drawImage(st.img, clampedX, clampedY, st.size, st.size);
          }
          ctx.restore();

          y += stickerStripHeight + 20;
        }

        // Address block (To / From)
        ctx.font = addressFont;
        ctx.textBaseline = 'top';
        for (let i = 0; i < recipientLines.length; i += 1) {
          const line = recipientLines[i];
          if (i === 0 && line.startsWith('To:')) {
            ctx.fillStyle = palette.addrLabel;
            ctx.font = 'italic 400 17px "Lora", Georgia, serif';
            const prefix = 'To: ';
            ctx.fillText(prefix, innerX, y);
            const prefixW = ctx.measureText(prefix).width;
            ctx.font = '700 17px "Lora", Georgia, serif';
            ctx.fillStyle = palette.addrText;
            ctx.fillText(line.slice(3).trimStart(), innerX + prefixW, y);
          } else {
            ctx.font = '700 17px "Lora", Georgia, serif';
            ctx.fillStyle = palette.addrText;
            ctx.fillText(line, innerX, y);
          }
          y += 26;
        }

        for (let i = 0; i < senderLines.length; i += 1) {
          const line = senderLines[i];
          if (i === 0 && line.startsWith('From:')) {
            ctx.fillStyle = palette.addrLabel;
            ctx.font = 'italic 400 17px "Lora", Georgia, serif';
            const prefix = 'From: ';
            ctx.fillText(prefix, innerX, y);
            const prefixW = ctx.measureText(prefix).width;
            ctx.font = '400 17px "Lora", Georgia, serif';
            ctx.fillStyle = palette.addrText;
            ctx.fillText(line.slice(5).trimStart(), innerX + prefixW, y);
          } else {
            ctx.font = '400 17px "Lora", Georgia, serif';
            ctx.fillStyle = palette.addrText;
            ctx.fillText(line, innerX, y);
          }
          y += 26;
        }
        y += 14;

        // Letter Title
        if (titleLines.length > 0) {
          ctx.font = titleFont;
          ctx.fillStyle = palette.titleText;
          ctx.textBaseline = 'top';
          for (const tLine of titleLines) {
            ctx.fillText(tLine, innerX, y);
            y += 35;
          }
          y += 14;
        }
      }

      // Letter Body lines
      ctx.font = bodyFont;
      ctx.fillStyle = palette.bodyText;
      ctx.textBaseline = 'top';
      for (const bLine of slice.bodyLines) {
        if (bLine) {
          ctx.fillText(bLine, innerX, y);
        }
        y += lineHeight;
      }

      // Attached Photos
      if (slice.photoBlocks.length > 0) {
        if (slice.bodyLines.length > 0) {
          y += 18;
        }
        for (const block of slice.photoBlocks) {
          const totalRowW =
            block.images.length === 1
              ? block.colWidth
              : block.colWidth * 2 + block.gap;
          const startX =
            block.images.length === 1
              ? innerX
              : innerX + (CONTENT_WIDTH - totalRowW) / 2;

          block.images.forEach((photoImg, idx) => {
            const frameX = startX + idx * (block.colWidth + block.gap);
            const frameY = y;
            const frameW = block.colWidth;
            const frameH = block.heights[idx];

            // Soft white border photo frame
            ctx.save();
            ctx.shadowColor = 'rgba(130, 100, 110, 0.2)';
            ctx.shadowBlur = 12;
            ctx.shadowOffsetY = 4;
            roundRectPath(ctx, frameX - 4, frameY - 4, frameW + 8, frameH + 8, 14);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.restore();

            ctx.save();
            roundRectPath(ctx, frameX, frameY, frameW, frameH, 10);
            ctx.clip();
            ctx.drawImage(photoImg, frameX, frameY, frameW, frameH);
            ctx.restore();

            roundRectPath(ctx, frameX, frameY, frameW, frameH, 10);
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.stroke();
          });

          y += block.rowHeight + 14;
        }
      }

      // Footer watermark & page marker
      const footerY = OUTER_PAD + slice.totalCardHeight - CARD_PAD_BOTTOM + 8;
      ctx.font = '600 12px "Quicksand", "Segoe UI", sans-serif';
      ctx.fillStyle = palette.tagText;
      ctx.textBaseline = 'middle';
      ctx.fillText('StudySpace Letters', innerX, footerY);

      if (totalPages > 1) {
        const pageLabel = `Page ${pageIdx + 1} of ${totalPages}`;
        const pw = ctx.measureText(pageLabel).width;
        ctx.fillText(pageLabel, innerX + CONTENT_WIDTH - pw, footerY);
      }

      const suffix = totalPages > 1 ? `-page-${pageIdx + 1}` : '';
      outputs.push({
        dataUrl: canvas.toDataURL('image/png'),
        fileName: `${baseName}${suffix}.png`,
        width: canvas.width,
        height: canvas.height,
      });
    }

    return { pages: outputs, baseName };
  } finally {
    for (const p of loadedPhotos) {
      if (p.cleanupUrl) {
        URL.revokeObjectURL(p.cleanupUrl);
      }
    }
  }
}

export async function dataUrlToPngFile(
  dataUrl: string,
  fileName: string
): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], fileName, { type: 'image/png' });
}
