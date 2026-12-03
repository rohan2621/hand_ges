import React from 'react';
import {
  Activity,
  BookOpen,
  Camera,
  Info,
  LayoutDashboard,
  MessageSquareText,
  Settings,
  WifiOff,
} from 'lucide-react';
import type { NavTab } from '../types';

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  offlineReady: boolean;
  browserOnline: boolean;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'recognize', label: 'Sign Recognition', icon: Camera },
  { id: 'text-to-sign', label: 'Text-to-Sign', icon: MessageSquareText },
  { id: 'dictionary', label: 'Sign Dictionary', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'about', label: 'About', icon: Info },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelect,
  offlineReady,
  browserOnline,
}) => {
  return (
    <aside className="w-full lg:w-60 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
      <div className="px-4 py-4 flex items-center justify-between lg:justify-start gap-3 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-sky-600 flex items-center justify-center shadow-sm">
            <Activity className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-semibold tracking-tight text-slate-900">ASL Bridge</h1>
            <p className="text-[11px] text-slate-500 font-mono">LOCAL WORKSPACE</p>
          </div>
        </div>
        <span className="lg:hidden text-[11px] font-mono px-2 py-0.5 rounded-sm bg-emerald-50 text-emerald-700 border border-emerald-200">
          OFFLINE AI
        </span>
      </div>

      <nav className="p-2 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] font-medium whitespace-nowrap transition-colors border-l-2 ${
                active
                  ? 'bg-sky-50 text-sky-700 border-sky-600 font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="hidden lg:block mt-auto p-3 border-t border-slate-200">
        <div className="rounded-md bg-slate-50 border border-slate-200 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
              Runtime
            </span>
            <span
              className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-sm border ${
                offlineReady
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
            >
              {offlineReady ? 'READY' : 'CHECK'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <WifiOff className="w-3.5 h-3.5 text-sky-600 shrink-0" />
            <span className="truncate">
              {browserOnline ? '100% Local Inference' : 'Network Offline • Active'}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
};
