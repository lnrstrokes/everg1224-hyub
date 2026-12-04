import React, { useState } from 'react';
import { IntegrationStatus } from '../types';
import { apiFetchJson } from '../utils/apiFetch';
import { Cpu, Sparkles, Send, ShieldCheck, CheckCircle, ExternalLink, Settings } from 'lucide-react';

interface AiStudioViewProps {
  integrationStatus: IntegrationStatus;
  onOpenSettings?: () => void;
}

interface SourceItem {
  uri: string;
  title: string;
}

export const AiStudioView: React.FC<AiStudioViewProps> = ({ integrationStatus, onOpenSettings }) => {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [sources, setSources] = useState<SourceItem[]>([]);

  const handleRunAi = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setResult(null);
    setSources([]);
    try {
      const { data } = await apiFetchJson('/api/ai/query', {
        method: 'POST',
        body: JSON.stringify({ prompt, model }),
      });
      if (data.success) {
        setResult(data.result);
        setSources(data.sources || []);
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
    'Which SaaS brands are actively sponsoring AI tool tutorials on YouTube right now?',
    'Write a natural, non-spammy 2-sentence YouTube comment outreach template for tech reviewers.',
    'What are typical 60-second YouTube integration CPM benchmarks for Tier 1 vs Tier 2 creators?',
    'Draft a sponsorship brief for a 45-second mid-roll integration in productivity software videos.',
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-blue-400" />
            <h2 className="text-xl font-bold text-white">Gemini AI Intelligence Command (Google Search Grounded)</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Run factual sponsorship research queries backed by Google Search grounding and server-side @google/genai.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/20">
          <ShieldCheck className="w-3.5 h-3.5" /> Server-Side Grounded AI
        </div>
      </div>

      {/* AI Query Runner */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-bold text-white">Query Intelligence Analyst</h3>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <span className="text-xs text-slate-400 font-medium">Model:</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
            >
              <option value="gemini-4-hydrogen">Gemini Flash (Recommended)</option>
              <option value="gemini-3.1-flash-lite">Gemini Flash Lite</option>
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
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="Ask about active YouTube sponsors, outreach comment angles, or regional CPM rates..."
            className="w-full bg-slate-950/80 border border-slate-800 rounded-xl p-4 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-all resize-none"
          />
          <div className="flex justify-end">
            <button
              onClick={handleRunAi}
              disabled={loading || !prompt.trim()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-lg shadow-blue-500/20 transition-all disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{loading ? 'Researching...' : 'Run Grounded Query'}</span>
            </button>
          </div>
        </div>

        {result && (
          <div className="mt-6 p-5 rounded-xl bg-slate-950/80 border border-slate-800 text-slate-200 text-sm leading-relaxed space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-blue-400 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" /> Factual Intelligence Output
            </div>
            <div className="whitespace-pre-wrap">{result}</div>

            {sources.length > 0 && (
              <div className="pt-4 border-t border-slate-800 space-y-2">
                <div className="text-xs font-bold text-slate-400 uppercase">Verified Grounding Sources</div>
                <div className="flex flex-wrap gap-2">
                  {sources.map((src, i) => (
                    <a
                      key={i}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs text-blue-400 hover:text-blue-300"
                    >
                      <span className="truncate max-w-xs">{src.title}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Connected Services Status + Quick Settings Button */}
      <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-800 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-bold text-white">Connected API Services (Primary &amp; Partner Failover)</h3>
          {onOpenSettings && (
            <button
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 text-xs font-semibold transition-all"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Edit / Add API Keys</span>
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-white">Gemini AI</span>
            <span className={`text-xs flex items-center gap-1 ${integrationStatus.gemini ? 'text-emerald-400' : 'text-amber-300'}`}>
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              {integrationStatus.gemini ? integrationStatus.geminiSource || 'Active' : 'Add Key'}
            </span>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-white">YouTube Primary</span>
            <span className={`text-xs flex items-center gap-1 ${integrationStatus.youtube ? 'text-emerald-400' : 'text-amber-300'}`}>
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              {integrationStatus.youtube ? integrationStatus.youtubeSource || 'Active' : 'Add Key'}
            </span>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/50 border border-emerald-500/20 flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-emerald-300">Partner YouTube</span>
            <span className={`text-xs flex items-center gap-1 ${integrationStatus.youtubePartner ? 'text-emerald-400' : 'text-slate-400'}`}>
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              {integrationStatus.youtubePartner ? integrationStatus.youtubePartnerSource || 'Active' : 'Optional'}
            </span>
          </div>
          <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-between gap-2">
            <span className="text-xs sm:text-sm font-semibold text-white">Tavily OSINT</span>
            <span className={`text-xs flex items-center gap-1 ${integrationStatus.tavily ? 'text-emerald-400' : 'text-slate-400'}`}>
              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
              {integrationStatus.tavily ? integrationStatus.tavilySource || 'Active' : 'Fallback'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
