import DOMPurify from 'dompurify';

export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds)) return '—';
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  const ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatPenalty(seconds: number): string {
  if (seconds <= 0) return 'no penalty';
  if (seconds % 60 === 0) return `+${seconds / 60} min`;
  return `+${seconds}s`;
}

const ALLOWED_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'a', 'code'];

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR: ['href', 'target', 'rel'] });
}

export function joinUrl(code: string): string {
  return `${window.location.origin}/join/${code}`;
}

export function teamLinkUrl(token: string): string {
  return `${window.location.origin}/t#${token}`;
}

export const TEAM_COLORS = ['#e4572e', '#2e86ab', '#3bb273', '#f2a541', '#8e5bd6', '#e84a8a', '#1fb5ad', '#7c6a46'];
