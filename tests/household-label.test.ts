import { describe, expect, it } from 'vitest';
import {
  accountEmailLine,
  householdCopyText,
  memberLine,
  menuHouseholdStatus,
  phaseWhenSignedIn,
  shortHouseholdId,
  type HouseholdFace,
} from '../src/sync/household-label';

const home = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';

function face(patch: Partial<HouseholdFace> = {}): HouseholdFace {
  return {
    householdId: home,
    inviteCode: 'K7M2Q9WX',
    email: 'taro@example.com',
    userId: 'me',
    members: [],
    ...patch,
  };
}

describe('household identity', () => {
  it('shortens a household id to eight comparable characters', () => {
    expect(shortHouseholdId(home)).toBe('A1B2C3D4');
    expect(shortHouseholdId(`  ${home.toUpperCase()}  `)).toBe('A1B2C3D4');
    expect(shortHouseholdId('ab-cd-ef')).toBe('ABCDEF');
    expect(shortHouseholdId('xyz-zzz')).toBe('XYZ-ZZZ');
  });

  it('keeps the menu label on the household id when the invite code changes', () => {
    expect(menuHouseholdStatus(face())).toBe('家 A1B2C3D4');
    expect(menuHouseholdStatus(face({ inviteCode: 'ZZZZ9999' }))).toBe('家 A1B2C3D4');
    expect(menuHouseholdStatus(face({ inviteCode: null }))).toBe('家 A1B2C3D4');
    expect(menuHouseholdStatus(face({ householdId: null }))).toBeNull();
    expect(menuHouseholdStatus(face({ householdId: '   ', inviteCode: 'K7M2Q9WX' }))).toBeNull();
  });

  it('copies the short id, the full id, and the invite code', () => {
    expect(householdCopyText(face())).toBe(`家のID A1B2C3D4\n${home}\n招待コード K7M2Q9WX`);
    expect(householdCopyText(face({ inviteCode: '  ' }))).toBe(`家のID A1B2C3D4\n${home}`);
    expect(householdCopyText(face({ householdId: null }))).toBeNull();
  });

  it('shows the signed-in email, or says it was not saved', () => {
    expect(accountEmailLine('  taro@example.com ')).toBe('taro@example.com');
    expect(accountEmailLine('')).toBe('メールアドレスは、この端末に残っていないよ');
  });

  it('counts members already loaded, and names everyone except this device', () => {
    expect(memberLine(face())).toBe('相手の参加を待っているよ');
    expect(
      memberLine(
        face({
          members: [{ userId: 'me', displayName: 'たろう' }],
        }),
      ),
    ).toBe('メンバー 1人 · 同じアカウントで他の端末からログインしても同期できるよ');
    expect(
      memberLine(
        face({
          members: [
            { userId: 'me', displayName: 'たろう' },
            { userId: 'you', displayName: 'はなこ' },
          ],
        }),
      ),
    ).toBe('メンバー 2人 · はなこ と共有中');
    expect(
      memberLine(
        face({
          members: [
            { userId: 'you', displayName: 'はなこ' },
            { userId: 'them', displayName: '  ' },
            { userId: 'other', displayName: 'じろう' },
          ],
        }),
      ),
    ).toBe('メンバー 3人 · はなこ、じろう と共有中');
    expect(
      memberLine(
        face({
          members: [
            { userId: 'me', displayName: 'たろう' },
            { userId: 'you', displayName: 'なまえ' },
          ],
        }),
      ),
    ).toBe('メンバー 2人');
  });
});

describe('signed-in sync phase', () => {
  it('reconnects an existing household instead of offering to create one', () => {
    expect(phaseWhenSignedIn({ householdId: home, hasCoupleKey: false, openedWithInvite: false })).toBe('passphrase');
    expect(phaseWhenSignedIn({ householdId: home, hasCoupleKey: false, openedWithInvite: true })).toBe('passphrase');
    expect(phaseWhenSignedIn({ householdId: `  ${home}  `, hasCoupleKey: true, openedWithInvite: false })).toBe('ready');
  });

  it('offers create or join only when the server has no household for this account', () => {
    expect(phaseWhenSignedIn({ householdId: null, hasCoupleKey: false, openedWithInvite: false })).toBe('choose');
    expect(phaseWhenSignedIn({ householdId: '   ', hasCoupleKey: false, openedWithInvite: false })).toBe('choose');
    expect(phaseWhenSignedIn({ householdId: null, hasCoupleKey: false, openedWithInvite: true })).toBe('join');
  });
});
