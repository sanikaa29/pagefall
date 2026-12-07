/**
 * Share a passage: a short excerpt, the book, and a free link to read it.
 *
 * Phones open the system share sheet. Browsers use the Web Share API where it
 * exists (mostly mobile browsers) and otherwise copy the text to the clipboard.
 */
import { Platform, Share } from 'react-native';
import type { Book, Passage } from './data';

export type ShareResult = 'shared' | 'copied' | 'failed';

export async function sharePassage(passage: Passage, book: Book): Promise<ShareResult> {
  const words = passage.text.replace(/\s+/g, ' ').split(' ');
  const excerpt = words.slice(0, 40).join(' ') + (words.length > 40 ? '…' : '');
  const message = `“${excerpt}”\n— ${book.title}, ${book.author}\nRead it free: ${book.url}`;

  if (Platform.OS === 'web') {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: book.title, text: message });
        return 'shared';
      }
      await navigator.clipboard.writeText(message);
      return 'copied';
    } catch {
      return 'failed'; // includes the user cancelling the share sheet
    }
  }

  try {
    await Share.share({ message });
    return 'shared';
  } catch {
    return 'failed';
  }
}
