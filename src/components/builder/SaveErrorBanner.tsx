import React from 'react';

interface Props {
  message: string | null;
  onRetry: () => void;
}

export const SaveErrorBanner = ({ message, onRetry }: Props) => {
  if (!message) return null;
  return (
    <div
      className="w-full max-w-4xl mx-auto mb-4 p-4 flex items-center justify-between gap-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700"
      role="alert"
    >
      <span>{message}</span>
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 font-medium bg-red-600 text-white rounded hover:bg-red-700 transition whitespace-nowrap"
      >
        Try again
      </button>
    </div>
  );
};
