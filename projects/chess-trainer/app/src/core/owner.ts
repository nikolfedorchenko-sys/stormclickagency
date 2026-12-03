/** SHA-256 від ніку в нижньому регістрі, шістнадцятковим рядком. Порожній рядок – якщо браузер не дає крипто-функцій. */
export async function nickHash(nick: string): Promise<string> {
  try {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(nick.trim().toLowerCase()));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}
