import { SyncError } from './types';

export function explainSyncError(error: unknown): string {
  if (error instanceof SyncError) return error.message;
  const message = error instanceof Error ? error.message : '';
  const lower = message.toLowerCase();
  if (!message) return 'うまくいかなかった。もう一度ためしてね';
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network request failed')) {
    return 'サーバーに届かなかった。オンラインか、URLを確認してね';
  }
  if (lower.includes('invalid login') || lower.includes('invalid_credentials') || lower.includes('invalid grant')) {
    return 'メールアドレスかパスワードが違うみたい';
  }
  if (lower.includes('email not confirmed')) return 'メールの確認がまだみたい。確認メールを開くか、Supabaseで確認をオフにしてね';
  if (lower.includes('already registered') || lower.includes('user already exists')) return 'そのメールは使われてる。ログインしてみてね';
  if (lower.includes('signups not allowed') || lower.includes('signup') && lower.includes('disabled')) {
    return 'メール登録がオフみたい。Supabaseの認証設定を見てね';
  }
  if (lower.includes('household full')) return 'この家は、もうふたりいるよ';
  if (lower.includes('invalid invite') || lower.includes('bad invite')) return '招待コードが違うみたい';
  if (lower.includes('already in household')) return 'このアカウントは、もう家に入ってるよ';
  if (lower.includes('ambiguous')) return '家の情報を読み込めなかった。もう一度ためしてね';
  if (lower.includes('forbidden')) return 'この家の記録は見られないよ';
  if (message === 'short') return '合言葉は8文字以上にしてね';
  if (lower.includes('does not exist') || lower.includes('schema cache') || lower.includes('could not find the function')) {
    return 'サーバーの準備がまだみたい。SQLを実行したか確認してね';
  }
  return 'うまくいかなかった。もう一度ためしてね';
}
