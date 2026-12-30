import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { X } from 'lucide-react';
import ui from '../shared/ui.module.css';
import styles from './Rooms.module.css';

const KEY = 'soma_room_side', LEAST = 280, MOST = 620, phone = () => matchMedia('(max-width: 780px)').matches;
const fit = (w: number) => Math.round(Math.max(LEAST, Math.min(MOST, innerWidth * .5, w)));

/** What's open beside the room, and how wide. On a phone it covers the room, so nothing is open at first, and then one at a time. */
export function useSide(chats: boolean) {
  const [open, setOpen] = useState(() => ({ work: !phone(), chat: !phone() })), [width, setWidth] = useState(() => fit(Number(localStorage.getItem(KEY)) || Math.min(340, innerWidth * .3)));
  const flip = (what: 'work' | 'chat') => () => setOpen(o => ({ ...(phone() ? { work: false, chat: false } : o), [what]: !o[what] }));
  const resize = (w: number) => { const to = fit(w); setWidth(to); try { localStorage.setItem(KEY, String(to)); } catch { /* it's only a width */ } };
  return { work: open.work, chat: open.chat && chats, flipWork: flip('work'), flipChat: flip('chat'), width, resize };
}

/** The line between the room and what's beside it. Drag it, or use the arrow keys. */
export function Edge({ width, resize }: { width: number; resize: (w: number) => void }) {
  const move = (e: PointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX); };
  const key = (e: KeyboardEvent) => { const by = { ArrowLeft: 24, ArrowRight: -24 }[e.key]; if (by) { e.preventDefault(); resize(width + by); } };
  return <div className={styles.edge} role="separator" aria-orientation="vertical" aria-label="Width of the side" aria-valuenow={width} aria-valuemin={LEAST} aria-valuemax={MOST} tabIndex={0} title="Drag to make this wider or narrower"
    onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={move} onKeyDown={key} />;
}

export const SideHead = ({ title, onClose }: { title: string; onClose: () => void }) => (
  <div className={styles.head}><h2>{title}</h2><button type="button" className={ui.icon} aria-label={`Close ${title.toLowerCase()}`} onClick={onClose}><X size={16} aria-hidden="true" /></button></div>
);
