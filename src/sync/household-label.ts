import type { HouseholdMember } from './types';

/** What the sync screen and menu can show without another schema. */
export interface HouseholdFace {
  householdId: string | null;
  inviteCode: string | null;
  email: string;
  userId: string | null;
  members: HouseholdMember[];
}

/** First 8 hex characters. Two phones compare this, because the invite code can be rotated. */
export function shortHouseholdId(householdId: string): string {
  const trimmed = householdId.trim();
  const hex = trimmed.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  return (hex || trimmed.toUpperCase()).slice(0, 8);
}

export function menuHouseholdStatus(face: HouseholdFace): string | null {
  const id = face.householdId?.trim() ?? '';
  if (!id) return null;
  const shortId = shortHouseholdId(id);
  if (!shortId) return null;
  return `家 ${shortId}`;
}

export function accountEmailLine(email: string): string {
  const trimmed = email.trim();
  return trimmed || 'メールアドレスは、この端末に残っていないよ';
}

export function memberLine(face: HouseholdFace): string {
  if (!face.members.length) return '相手の参加を待っているよ';
  const count = face.members.length;
  const names = face.members
    .filter((member) => member.userId !== face.userId)
    .map((member) => member.displayName.trim())
    .filter((name) => name && name !== 'なまえ');
  if (!names.length) {
    if (count === 1) return 'メンバー 1人 · 同じアカウントで他の端末からログインしても同期できるよ';
    return `メンバー ${count}人`;
  }
  return `メンバー ${count}人 · ${names.join('、')} と共有中`;
}

export type SignedInSyncPhase = 'ready' | 'passphrase' | 'join' | 'choose';

/**
 * Once a household id is known — including one just read from the server —
 * never offer 「家をつくる」. A missing couple key means reconnect with the passphrase.
 */
export function phaseWhenSignedIn(input: {
  householdId: string | null;
  hasCoupleKey: boolean;
  openedWithInvite: boolean;
}): SignedInSyncPhase {
  const id = input.householdId?.trim() ?? '';
  if (id && input.hasCoupleKey) return 'ready';
  if (id) return 'passphrase';
  if (input.openedWithInvite) return 'join';
  return 'choose';
}

/** Short id, full id, and the current invite code, so a paste can be compared exactly. */
export function householdCopyText(face: HouseholdFace): string | null {
  const id = face.householdId?.trim() ?? '';
  if (!id) return null;
  const shortId = shortHouseholdId(id);
  const lines = [`家のID ${shortId}`, id];
  const invite = face.inviteCode?.trim() ?? '';
  if (invite) lines.push(`招待コード ${invite}`);
  return lines.join('\n');
}
