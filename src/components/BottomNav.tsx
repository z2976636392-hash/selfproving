import {
  BookOpenCheck,
  CalendarCheck2,
  Layers,
  Sparkles,
  UserRoundCog,
} from 'lucide-react';
import { hapticSelection } from '../utils/haptics';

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
      className="fixed bottom-[calc(0.65rem+env(safe-area-inset-bottom,0px))] left-1/2 z-40 w-[calc(100%-2rem)] max-w-[calc(28rem-2rem)] -translate-x-1/2 rounded-full border border-black/[0.07] bg-white/82 px-1.5 py-1.5 shadow-[0_10px_30px_-8px_rgba(24,24,27,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl"
    >
      <div className="grid grid-cols-5 items-center gap-0.5">
        {NAV_ITEMS.map(({ key, label, Icon }) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                if (key !== activeTab) {
                  void hapticSelection();
                }
                onSelect(key);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-full py-1.5 transition-all active:scale-95 ${
                isActive
                  ? 'bg-[#0F4C81]/[0.09] text-[#0F4C81] font-semibold'
                  : 'text-zinc-400 hover:text-zinc-600'
              }`}
            >
              <div className="relative">
                <Icon
                  className={`h-[18px] w-[18px] ${
                    isActive ? 'stroke-[2.25]' : 'stroke-[1.75]'
                  }`}
                />
                {key === 'review' && dueReviewCount > 0 && (
                  <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-zinc-900 px-1 text-[9px] font-bold text-white">
                    {dueReviewCount > 99 ? '99+' : dueReviewCount}
                  </span>
                )}
              </div>
              <span className="text-[10px] leading-none tracking-tight">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
