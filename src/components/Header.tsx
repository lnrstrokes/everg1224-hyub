import React from 'react';
import { TabType } from '../types';
import { 
  LayoutDashboard, 
  Users, 
  Tag, 
  TrendingUp, 
  Server, 
  Rocket, 
  Cpu, 
  FileText, 
  Sparkles,
  Target,
  Settings,
  Download,
  Lock,
  CheckCircle2,
  RefreshCw
} from 'lucide-react';

interface HeaderProps {
  currentTab: TabType;
  onTabChange: (tab: TabType) => void;
  isOnline: boolean;
  onInstallClick: () => void;
  canInstall: boolean;
  onLockApp?: () => void;
  /** Re-reads saved state from storage. No API call, no quota cost. */
  onRefresh?: () => void;
  refreshing?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  onTabChange,
  isOnline,
  onInstallClick,
  canInstall,
  onLockApp,
  onRefresh,
  refreshing = false
}) => {
  const navItems: { id: TabType; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'leads', label: 'Leads', icon: <Users className="w-4 h-4" /> },
    { id: 'mentions', label: 'Brand Mentions', icon: <Tag className="w-4 h-4" /> },
    { id: 'market', label: 'Market Intel', icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'queue', label: 'API Queue', icon: <Server className="w-4 h-4" /> },
    { id: 'strategy', label: 'Strategy Packs', icon: <Rocket className="w-4 h-4" /> },
    { id: 'ai', label: 'AI Command', icon: <Cpu className="w-4 h-4" /> },
    { id: 'reports', label: 'Reports', icon: <FileText className="w-4 h-4" /> },
    { id: 'intel', label: 'Intel Report', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'opportunities', label: 'Opportunity Finder', icon: <Target className="w-4 h-4" /> },
    { id: 'approve', label: 'Approve Leads', icon: <CheckCircle2 className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <header className="sticky top-0 z-40 bg-slate-950/80 backdrop-blur-md border-b border-slate-800/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          
          {/* Logo & Title */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/20 text-white font-black text-lg shrink-0">
              E
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100 tracking-tight text-sm sm:text-lg truncate">Evergreen Intel Engine</span>
              </div>
              <div className="text-xs text-slate-400 hidden sm:block truncate">
                Discover audiences · Track commercial activity · Find clean video slots
              </div>
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2.5">
            {/* Connection Status Dot */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/80 border border-slate-800 text-xs text-slate-300">
              <span 
                className={`w-2.5 h-2.5 rounded-full ${isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`}
                title={isOnline ? 'Connected to live intelligence engine' : 'Offline mode — serving cached signals'}
              />
              <span className="hidden md:inline">{isOnline ? 'Live Engine' : 'Offline Mode'}</span>
            </div>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                title="Re-read saved searches and reports from storage (no new scan, no API cost). Reports are snapshots captured at generation time; refresh will not change their numbers. Run a new search and generate a report to update them."
                aria-label="Refresh saved data from storage"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 text-xs font-semibold transition-all disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{refreshing ? 'Refreshing…' : 'Refresh'}</span>
              </button>
            )}

            {onLockApp && (
              <button
                type="button"
                onClick={onLockApp}
                title="Lock Evergreen Intel Engine"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 text-xs font-semibold transition-all"
              >
                <Lock className="w-3.5 h-3.5 text-blue-400" />
                <span className="hidden sm:inline">Lock</span>
              </button>
            )}

            {/* PWA Install Button */}
            {canInstall && (
              <button
                onClick={onInstallClick}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install PWA</span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex overflow-x-auto space-x-1 py-2 scrollbar-none border-t border-slate-800/50">
          {navItems.map(item => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all relative ${
                  isActive
                    ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/60'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500 text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
