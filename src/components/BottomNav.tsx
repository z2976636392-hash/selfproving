import {
  BookOpenCheck,
  Bot,
  CalendarCheck2,
  Layers,
  ScanText,
  UserRoundCog,
} from 'lucide-react';

export type TabKey =
  | 'dashboard'
  | 'subjects'
  | 'review'
  | 'explain'
  | 'ai'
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
  { key: 'review', label: '复习', Icon: Layers },
  { key: 'explain', label: 'AI讲解', Icon: ScanText },
  { key: 'ai', label: 'AI助教', Icon: Bot },
  { key: 'settings', label: '我的', Icon: UserRoundCog },
];

export function BottomNav({ activeTab, dueReviewCount, onSelect }: BottomNavProps) {
  return (
    <nav
      aria-label="底部主导航"
      className="fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-slate-200/80 bg-white/95 backdrop-blur-md safe-bottom"
    >
      <div className="grid grid-cols-6 px-0.5 py-1.5">
        {NAV_ITEMS.map(({ key, label, Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 transition-colors ${
                isActive
                  ? 'text-[#0F4C81] font-semibold'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <div className="relative">
                <Icon className={`h-5 w-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                {key === 'review' && dueReviewCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                    {dueReviewCount > 99 ? '99+' : dueReviewCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] leading-none">{label}</span>
              {isActive && (
                <span className="mt-0.5 h-1 w-4 rounded-full bg-[#0F4C81]" />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
