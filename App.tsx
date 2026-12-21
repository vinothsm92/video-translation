
import React from 'react';
import { Layout } from './components/Layout';
import { VideoProcessor } from './components/VideoProcessor';

function App() {
  return (
    <Layout>
      {/* Hero Section - Visible only on Desktop/Tablet */}
      <section className="hidden md:block mb-16 text-center max-w-3xl mx-auto">
        <h1 className="text-4xl md:text-6xl font-extrabold text-slate-900 dark:text-white tracking-tight mb-6">
          Translate Indian Videos <br />
          <span className="text-indigo-600 dark:text-indigo-400">to Multi-languages Instantly.</span>
        </h1>
        <p className="text-lg text-slate-600 dark:text-slate-400 leading-relaxed">
          The all-in-one hub for converting regional Indian audio into professional translations. 
          Upload your Tamil, Hindi, Telugu, Kannada, or Malayalam videos and get smart transcripts.
        </p>
      </section>

      {/* Main Processor - Always Visible, adjusts layout internally */}
      <VideoProcessor />

      {/* Feature Section - Visible only on Desktop */}
      <section className="hidden md:grid mt-24 mb-16 grid-cols-1 md:grid-cols-3 gap-8">
        <div className="bg-white dark:bg-slate-900/90 p-8 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md dark:hover:border-slate-700 transition-all">
          <div className="w-12 h-12 bg-amber-100 dark:bg-amber-500/15 rounded-xl flex items-center justify-center mb-6">
            <svg className="w-6 h-6 text-amber-600 dark:text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-3">Regional Recognition</h3>
          <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
            Our technology accurately detects nuances in Tamil, Hindi, Telugu, Kannada, and Malayalam automatically.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900/90 p-8 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md dark:hover:border-slate-700 transition-all">
          <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-500/15 rounded-xl flex items-center justify-center mb-6">
            <svg className="w-6 h-6 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5h12M9 3v2m1.048 9.583L9 14.053M3.346 9m11.196 10l-2.42-3.423M16.19 19.192a8.384 8.384 0 001.303-3.192m-4.591-1.302A8.385 8.385 0 0115.19 13.5m0 0l2.42-3.423" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-3">Fluent Translation</h3>
          <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
            Beyond literal word replacement, our system understands context to provide translations that sound like a native speaker.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900/90 p-8 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md dark:hover:border-slate-700 transition-all">
          <div className="w-12 h-12 bg-indigo-100 dark:bg-indigo-500/15 rounded-xl flex items-center justify-center mb-6">
            <svg className="w-6 h-6 text-indigo-600 dark:text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-3">Lightning Fast</h3>
          <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
            Optimized pipeline for high-speed inference for near-instant results on videos under 2 minutes.
          </p>
        </div>
      </section>
    </Layout>
  );
}

export default App;
