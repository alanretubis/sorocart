import React from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

interface Props {
  message: string | null;
  onRetry: () => void;
}

export const SaveErrorBanner = ({ message, onRetry }: Props) => {
  if (!message) return null;
  return (
    <Alert variant="destructive" className="w-full max-w-4xl mx-auto mb-4 flex items-center justify-between gap-4">
      <span>{message}</span>
      <Button type="button" size="sm" onClick={onRetry} className="whitespace-nowrap bg-blue-600 hover:bg-blue-700">
        Try again
      </Button>
    </Alert>
  );
};
