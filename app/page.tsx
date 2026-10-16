import { redirect } from 'next/navigation';

/** Dedicated production product: the root route opens Studio directly.
 * The original editor remains internal for compatibility with existing drafts. */
export default function Home() {
  redirect('/studio');
}
