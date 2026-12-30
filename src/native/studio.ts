/**
 * Draws characters for the iPhone app with the website's own 3D
 * (src/components/Character/three). The app keeps one of these in a web view:
 * out of sight it takes the pictures shown beside names, and on the character
 * page it is the big one that moves (ios/Soma/Together/Studio.swift).
 */
import { FIRST, readSelf, SCENES, type Self } from '../lib/character';
import { able, live, photo, wall } from '../components/Character/three/view';
import { act, me, type Act } from '../components/Character/pose';

const canvas = () => { let c = document.querySelector('canvas'); if (!c) { c = document.createElement('canvas'); document.body.append(c); } return c; };
let stop = () => {}, now = '';
const api = {
  able: () => able(),
  /** One held-still picture, as a PNG. */
  photo: async (look: string, top: string, px: number) => (await photo(readSelf(look) ?? FIRST, top, px, () => false))?.toDataURL('image/png') ?? null,
  /** The place behind a character. */
  wall: (scene: string, w: number, h: number) => {
    const c = document.createElement('canvas'); c.style.cssText = `position:fixed;left:-9999px;width:${w}px;height:${h}px`; document.body.append(c);
    try { wall(c, (scene in SCENES ? scene : 'library') as Self['scene']); return c.toDataURL('image/jpeg', .86); } finally { c.remove(); }
  },
  /** The big one. It looks where a finger is and studies when left alone. */
  show: (look: string, top: string) => {
    const self = readSelf(look), key = [look, top].join(); if (!self || key === now) return;
    // The scene is behind it, not part of it.
    if (now && now.split('.').slice(0, 7).join() === key.split('.').slice(0, 7).join() && now.split(',')[1] === top) { now = key; return; }
    now = key; const before = stop; stop = live(canvas(), self, top); before();
  },
  look: (x: number, y: number) => { me.held = performance.now(); me.turn = x; me.nod = y; },
  act: (a: Act) => act(a),
  hide: () => { stop(); stop = () => {}; now = ''; },
};
Object.assign(window, { studio: api });
