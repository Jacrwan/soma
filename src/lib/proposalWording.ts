// Past tense the model uses for things that only happen on Accept, with the
// plain verb to suggest instead.
const VERBS: Record<string, string> = {
  removed: 'remove', deleted: 'delete', moved: 'move', added: 'add', renamed: 'rename', updated: 'update',
  rescheduled: 'reschedule', scheduled: 'schedule', extended: 'extend', combined: 'combine', merged: 'merge',
  marked: 'mark', shortened: 'shorten', created: 'create', replaced: 'replace', changed: 'change',
  shifted: 'shift', dropped: 'drop', cancelled: 'cancel', canceled: 'cancel',
};
const verb = `(${Object.keys(VERBS).join('|')})`;
// A sentence (or a clause after "Got it —") that opens with a claim: "Removed X",
// "I've moved X", "Renamed and moved X".
const CLAIM = new RegExp(`(^|[.!?]\\s+|[—–:]\\s*|\\s-\\s)(?:I(?:'ve| have)\\s+)?${verb}\\b(?:(\\s+and\\s+)${verb}\\b)?`, 'gi');

// The label Soma used to open with; a person doesn't talk that way (2026-12-02).
const LABEL = /(^|[.!?]\s+|[—–]\s*)suggested:\s*([a-z]+)/gi;
const BASE = new Set(Object.values(VERBS));

/**
 * Soma is told never to say a change was made, since it is a proposal until
 * Accept, and still wrote "Removed Lab 4 from today" above an unaccepted
 * card. A sentence that opens by claiming a change is reworded as what Soma
 * would do: "Removed Lab 4" → "I'd remove Lab 4".
 */
export function asProposal(reply: string): string {
  return reply
    .replace(LABEL, (_all, lead: string, word: string) => BASE.has(word.toLowerCase()) ? `${lead}I'd ${word.toLowerCase()}` : `${lead}${word[0].toUpperCase()}${word.slice(1)}`)
    .replace(CLAIM, (_all, lead: string, first: string, and?: string, second?: string) => `${lead}I'd ${VERBS[first.toLowerCase()]}${and && second ? `${and}${VERBS[second.toLowerCase()]}` : ''}`);
}
