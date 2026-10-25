'use client';

import { useAuthStore } from '@/store/authStore';
import { useStellarWallet } from '@/hooks/useStellarWallet';

export default function Home() {
  const { publicKey, isConnected } = useAuthStore();
  const { connectFreighter, handleDisconnect, isLoading } = useStellarWallet();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-24 bg-slate-50">
      <div className="text-center max-w-2xl">
        <h1 className="text-5xl font-extrabold text-slate-900 mb-6">
          SoroCart
        </h1>
        <p className="text-xl text-slate-600 mb-8">
          The decentralized drag-and-drop store creator powered by the Stellar Network.
        </p>

        <div className="flex flex-col items-center gap-4">
          {!isConnected ? (
            <button
              onClick={connectFreighter}
              disabled={isLoading}
              className="px-6 py-3 bg-blue-600 text-white rounded-full font-semibold hover:bg-blue-700 transition-colors disabled:bg-blue-400"
            >
              {isLoading ? 'Connecting...' : 'Connect Freighter Wallet'}
            </button>
          ) : (
            <div className="flex flex-col items-center gap-4 p-6 bg-white rounded-2xl shadow-sm border border-slate-200">
              <p className="text-sm text-slate-500">Connected Wallet</p>
              <p className="font-mono text-xs break-all bg-slate-100 p-2 rounded border border-slate-200 max-w-xs">
                {publicKey}
              </p>
              <button
                onClick={handleDisconnect}
                className="text-sm text-red-500 hover:underline"
              >
                Disconnect
              </button>
            </div>
          )}
        </div>

        <div className="mt-12 p-4 bg-blue-50 text-blue-800 rounded-lg border border-blue-100 inline-block">
          🚀 Infrastructure: Docker Scaffold & PWA Shell Active
        </div>
      </div>
    </main>
  )
}
