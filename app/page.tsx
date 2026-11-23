import { redirect } from 'next/navigation';

/** Abekyo is focused on voiceover generation; send the root URL straight there. */
export default function HomePage(): never {
  redirect('/voiceover');
}
