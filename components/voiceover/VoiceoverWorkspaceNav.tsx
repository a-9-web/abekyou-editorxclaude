import Link from 'next/link';

type VoiceoverWorkspaceSection = 'generator' | 'history' | 'instructions' | 'accounts';

interface VoiceoverWorkspaceNavProps {
  active: VoiceoverWorkspaceSection;
}

const links: Array<{ href: string; label: string; section: VoiceoverWorkspaceSection | 'library' }> = [
  { href: '/voiceover', label: 'Gemini TTS', section: 'generator' },
  { href: '/voiceover/history', label: 'History', section: 'history' },
  { href: '/voiceover/instructions', label: 'Instructions', section: 'instructions' },
  { href: '/voiceover/accounts', label: 'Gemini Accounts', section: 'accounts' },
  { href: '/', label: 'Project library', section: 'library' },
];

export default function VoiceoverWorkspaceNav({ active }: VoiceoverWorkspaceNavProps) {
  return (
    <nav aria-label="Voiceover workspace" className="flex flex-wrap items-center gap-2">
      {links.map(link => {
        const selected = link.section === active;
        return (
          <Link key={link.section} href={link.href} aria-current={selected ? 'page' : undefined}
            className={selected
              ? 'rounded-lg border border-violet-400/30 bg-violet-400/10 px-3 py-2 text-xs font-semibold text-violet-100'
              : 'rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-400 transition hover:border-white/20 hover:bg-white/[0.05] hover:text-white'}>
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
