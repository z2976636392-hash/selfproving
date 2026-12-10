import {
  BookOpenCheck,
  CalendarCheck2,
  Layers,
  Sparkles,
  UserRoundCog,
} from 'lucide-react';

export type TabKey =
  | 'dashboard'
  | 'subjects'
  | 'ai'
  | 'review'
  | 'settings';

interface BottomNavProps {
  activeTab: TabKey;
  dueReviewCount: number;
  onSelect: (tab: TabKey) => void;
}

const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  Icon: typeof CalendarCheck2;
}> = [
  { key: 'dashboard', label: '今日', Icon: CalendarCheck2 },
  { key: 'subjects', label: '考纲', Icon: BookOpenCheck },
  { key: 'ai', label: 'AI', Icon: Sparkles },
  { key: 'review', label: '复习', Icon: Layers },
  { key: 'settings', label: '我的', Icon: UserRoundCog },
];

export function BottomNav({ activeTab, dueReviewCount, onSelect }: BottomNavProps) {
  return (
    <nav
      aria-label="底部主导航"
      className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-black/[0.06] bg-white/88 backdrop-blur-xl safe-bottom"
    >
      <div className="grid grid-cols-5 px-2 py-1.5">
        {NAV_ITEMS.map(({ key, label, Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(key)}
              className={`relative flex flex-col items-center justify-center gap-1 rounded-xl py-1 transition-colors ${
                isActive
                  ? 'text-[#0F4C81] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-600'
              }`}
            >
              <div className="relative">
                <Icon
                  className={`h-[19px] w-[19px] ${
                    isActive ? 'stroke-[2.2]' : 'stroke-[1.7]'
                  }`}
                />
                {key === 'review' && dueReviewCount > 0 && (
                  <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-900 px-1 text-[9px] font-bold text-white">
                    {dueReviewCount > 99 ? '99+' : dueReviewCount}
                  </span>
                )}
              </div>
              <span className="text-[10.5px] leading-none tracking-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
