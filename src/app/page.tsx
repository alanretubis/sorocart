'use client';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';
import { Canvas } from '@/components/builder/Canvas';

export default function Home() {
  const { publicKey, isConnected } = useAuthStore();
  const { connectFreighter, handleDisconnect, isLoading } = useStellarWallet();

  return (
    <main className="min-h-screen bg-slate-50 py-12 px-4">
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-col items-center text-center mb-12">
          <h1 className="text-5xl font-extrabold text-slate-900 mb-4">SoroCart</h1>
          <p className="text-xl text-slate-600 max-w-2xl">
            The decentralized drag-and-drop store creator powered by the Stellar Network.
          </p>
          
          <div className="mt-8">
            {!isConnected ? (
              <button
                onClick={connectFreighter}
                disabled={isLoading}
                className="px-8 py-3 bg-blue-600 text-white rounded-full font-semibold hover:bg-blue-700 transition-all shadow-lg disabled:bg-blue-400"
              >
                {isLoading ? 'Connecting...' : 'Connect Freighter Wallet'}
              </button>
            ) : (
              <div className="flex items-center gap-4 p-3 bg-white rounded-full shadow-sm border border-slate-200 px-6">
                <span className="text-sm font-medium text-slate-500">Connected:</span>
                <span className="font-mono text-xs text-slate-800">{publicKey?.slice(0, 6)}...{publicKey?.slice(-6)}</span>
                <button
                  onClick={handleDisconnect}
                  className="text-sm text-red-500 hover:text-red-700 font-medium ml-2"
                >
                  Disconnect
                </button>
              </div>
            )}
          </div>
        </div>

        {isConnected && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Sidebar (Mockup for now) */}
            <div className="lg:col-span-3 p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
              <h3 className="font-bold text-slate-800 mb-4">Components</h3>
              <div className="flex flex-col gap-2">
                {['Hero', 'Product Grid', 'Text Block', 'Contact Form'].map(item => (
                  <div key={item} className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-600 cursor-not-allowed opacity-60">
                    {item}
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-slate-400 mt-4 italic">Drag & Drop enabled in canvas</p>
            </div>

            {/* Canvas */}
            <div className="lg:col-span-9">
              <Canvas publicKey={publicKey!} />
            </div>
          </div>
        )}

        {!isConnected && (
          <div className="mt-20 text-center">
            <p className="text-slate-400 text-sm italic">Please connect your wallet to start building your store.</p>
          </div>
        )}
      </div>
    </main>
  )
}
