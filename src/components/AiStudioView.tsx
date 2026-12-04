import React, { useState } from 'react';
import { ApiKeys } from '../types';
import { Cpu, Sparkles, Send, Key, CheckCircle, ShieldCheck } from 'lucide-react';

interface AiStudioViewProps {
  apiKeys: ApiKeys;
  onSaveKey: (keyName: string, keyValue: string) => void;
  onClearKey: (keyName: string) => void;
}

export const AiStudioView: React.FC<AiStudioViewProps> = ({ apiKeys, onSaveKey, onClearKey }) => {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({
    gemini: '',
    groq: '',
    youtube: '',
    search: '',
    outreach: ''
  });

  const handleRunAi = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch('/api/ai/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, model })
      });
      const data = await res.json();
      if (data.success) {
        setResult(data.result);
      } else {
        setResult(`Error: ${data.error || 'Failed to generate response'}`);
      }
    } catch (err: any) {
      setResult(`Network Error: ${err.message || 'Could not connect to backend'}`);
    } finally {
      setLoading(false);
    }
  };

  const templates = [
    'Analyze top 3 high-converting sponsor niches in AI tools for Q1 2027.',
    'Write a persuasive 3-sentence outreach pitch for a 60s YouTube integration.',
    'Calculate optimal CPM rate for a Tier 2 European channel with 60k daily views.',
    'Draft an OSINT discovery query to find business emails for top crypto channels.'
  ];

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
            <Cpu className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white">Gemini AI Intelligence Command</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Execute advanced sponsor intelligence queries and manage API authentication keys.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
          <ShieldCheck className="w-3.5 h-3.5" /> @google/genai SDK Active
        </div>
      </div>

      {/* AI Query Runner */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-bold text-white">Query AI Assistant</h3>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <span className="text-xs text-slate-400 font-medium">Model:</span>
            <select
              value={model}
              onChange={e => setModel(e.target.value)}
              className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
            >
              <option value="gemini-2.5-flash">Gemini 2.5 Flash</option>
              <option value="gemini-2.5-pro">Gemini 2.5 Pro</option>
              <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
            </select>
          </div>
        </div>

        {/* Templates */}
        <div className="flex flex-wrap gap-2">
          {templates.map((tpl, idx) => (
            <button
              key={idx}
              onClick={() => setPrompt(tpl)}
              className="px-3 py-1.5 rounded-xl bg-slate-950/60 hover:bg-slate-800/80 text-xs text-slate-300 border border-slate-800 transition-all text-left"
            >
              {tpl}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          <textarea
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            rows={3}
            placeholder="Ask AI about sponsorship strategies, creator rate benchmarks, or OSINT discovery..."
            className="w-full bg-slate-950/80 border border-slate-800 rounded-xl p-4 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-all resize-none"
          />
          <div className="flex justify-end">
            <button
              onClick={handleRunAi}
              disabled={loading || !prompt.trim()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-lg shadow-blue-500/20 transition-all disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{loading ? 'Synthesizing Intel...' : 'Run AI Query'}</span>
            </button>
          </div>
        </div>

        {result && (
          <div className="mt-6 p-5 rounded-xl bg-slate-950/80 border border-slate-800 text-slate-200 text-sm leading-relaxed whitespace-pre-wrap">
            <div className="flex items-center gap-2 text-xs font-bold text-blue-400 uppercase tracking-wider mb-2">
              <Sparkles className="w-3.5 h-3.5" /> AI Intelligence Output
            </div>
            {result}
          </div>
        )}
      </div>

      {/* API Key Configuration Grid */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Key className="w-5 h-5 text-indigo-400" />
          <h3 className="text-base font-bold text-white">API Key Manager</h3>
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
