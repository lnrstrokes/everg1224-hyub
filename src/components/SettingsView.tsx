import React, { useState } from 'react';
import { CpmSettings, ApiKeys } from '../types';
import { Settings, Sliders, Key, Save, CheckCircle } from 'lucide-react';

interface SettingsViewProps {
  cpmSettings: CpmSettings;
  onSaveCpm: (settings: CpmSettings) => void;
  apiKeys: ApiKeys;
  onSaveKey: (keyName: string, keyValue: string) => void;
  onClearKey: (keyName: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  cpmSettings,
  onSaveCpm,
  apiKeys,
  onSaveKey,
  onClearKey
}) => {
  const [tier1Min, setTier1Min] = useState(cpmSettings.tier1Min);
  const [tier1Max, setTier1Max] = useState(cpmSettings.tier1Max);
  const [tier2Min, setTier2Min] = useState(cpmSettings.tier2Min);
  const [tier2Max, setTier2Max] = useState(cpmSettings.tier2Max);
  const [tier3Min, setTier3Min] = useState(cpmSettings.tier3Min);
  const [tier3Max, setTier3Max] = useState(cpmSettings.tier3Max);

  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({
    gemini: '',
    groq: '',
    youtube: '',
    search: '',
    outreach: ''
  });

  const handleSaveCpmClick = () => {
    onSaveCpm({
      tier1Min: Number(tier1Min),
      tier1Max: Number(tier1Max),
      tier2Min: Number(tier2Min),
      tier2Max: Number(tier2Max),
      tier3Min: Number(tier3Min),
      tier3Max: Number(tier3Max)
    });
  };

  const keyConfigs = [
    { id: 'gemini', name: 'Gemini API Key', placeholder: 'AIzaSy… paste your Gemini API key here', group: 'AI', defaultModel: true },
    { id: 'groq', name: 'Groq API Key', placeholder: 'gsk_… paste your Groq API key here', group: 'AI' },
    { id: 'youtube', name: 'YouTube API Key', placeholder: 'AIzaSy… paste your YouTube API key here', group: 'Discovery' },
    { id: 'search', name: 'Search API Key', placeholder: 'sk-... paste your search API key here', group: 'Search' },
    { id: 'outreach', name: 'Outreach API Key', placeholder: 'sk-... paste your outreach API key here', group: 'Outreach' }
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-slate-300" />
            <h2 className="text-xl font-bold text-white">Engine Settings &amp; CPM Benchmarks</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Configure regional valuation rate benchmarks and server-side API keys.
          </p>
        </div>
      </div>

      {/* CPM Rate Benchmarks */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-6">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-blue-400" />
          <h3 className="text-base font-bold text-white">Regional CPM Valuation Benchmarks</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Tier 1 */}
          <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
            <div>
              <div className="font-bold text-white text-base">Tier 1 Markets</div>
              <div className="text-xs text-blue-400 mt-0.5">${tier1Min} – ${tier1Max} CPM</div>
              <div className="text-[11px] text-slate-400 mt-1">United States, United Kingdom, Canada, Australia</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium">Min / Max CPM ($)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.5"
                  value={tier1Min}
                  onChange={e => setTier1Min(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  step="0.5"
                  value={tier1Max}
                  onChange={e => setTier1Max(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Tier 2 */}
          <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
            <div>
              <div className="font-bold text-white text-base">Tier 2 Markets</div>
              <div className="text-xs text-purple-400 mt-0.5">${tier2Min} – ${tier2Max} CPM</div>
              <div className="text-[11px] text-slate-400 mt-1">European Union, Japan, South Korea, Singapore</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium">Min / Max CPM ($)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.5"
                  value={tier2Min}
                  onChange={e => setTier2Min(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  step="0.5"
                  value={tier2Max}
                  onChange={e => setTier2Max(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Tier 3 */}
          <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 space-y-4">
            <div>
              <div className="font-bold text-white text-base">Tier 3 Markets</div>
              <div className="text-xs text-amber-400 mt-0.5">${tier3Min} – ${tier3Max} CPM</div>
              <div className="text-[11px] text-slate-400 mt-1">India, Bangladesh, Pakistan, Global Emerging</div>
            </div>
            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium">Min / Max CPM ($)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.1"
                  value={tier3Min}
                  onChange={e => setTier3Min(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <input
                  type="number"
                  step="0.1"
                  value={tier3Max}
                  onChange={e => setTier3Max(Number(e.target.value))}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={handleSaveCpmClick}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
          >
            <Save className="w-4 h-4" />
            <span>Save CPM Benchmarks</span>
          </button>
        </div>
      </div>

      {/* API Key Management */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Key className="w-5 h-5 text-indigo-400" />
          <h3 className="text-base font-bold text-white">Server-Side API Key Management</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {keyConfigs.map(k => {
            const isSet = apiKeys[k.id];
            return (
              <div key={k.id} className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-white flex items-center gap-2">
                    {k.name}
                    {k.defaultModel && <span className="px-2 py-0.5 rounded-full text-[9px] font-semibold bg-blue-500/20 text-blue-300">Default</span>}
                  </span>
                  <span className="text-xs text-slate-400">{k.group}</span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="password"
                    value={keyInputs[k.id] || ''}
                    onChange={e => setKeyInputs({ ...keyInputs, [k.id]: e.target.value })}
                    placeholder={k.placeholder}
                    className="flex-1 bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    onClick={() => {
                      if (keyInputs[k.id]) {
                        onSaveKey(k.id, keyInputs[k.id]);
                        setKeyInputs({ ...keyInputs, [k.id]: '' });
                      }
                    }}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-all"
                  >
                    Save
                  </button>
                  {isSet && (
                    <button
                      onClick={() => onClearKey(k.id)}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-all"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className={`text-xs flex items-center gap-1.5 ${isSet ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {isSet ? <CheckCircle className="w-3.5 h-3.5" /> : '○'}
                  <span>{isSet ? 'Stored securely server-side (masked)' : 'Unset — using simulated high-fidelity fallback'}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
