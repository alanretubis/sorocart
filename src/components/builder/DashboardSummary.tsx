'use client';

import React from 'react';
import { Card } from '@/components/ui/card';

interface Props {
  // Null when the product list could not be loaded.
  productCount: number | null;
  contactSubmissionCount: number;
  newsletterSubscriberCount: number;
  isLoading: boolean;
}

export const DashboardSummary = ({ productCount, contactSubmissionCount, newsletterSubscriberCount, isLoading }: Props) => {
  return (
    <Card className="p-6 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Dashboard</h3>

      <div className="grid grid-cols-2 gap-3">
        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <p className="text-xs font-medium text-slate-500">Products</p>
          {isLoading ? (
            <p className="text-2xl font-bold text-slate-300">...</p>
          ) : productCount === null ? (
            <p className="text-sm text-slate-700">Couldn&apos;t load</p>
          ) : (
            <p className="text-2xl font-bold text-slate-800">{productCount}</p>
          )}
        </div>
        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <p className="text-xs font-medium text-slate-500">Contact Submissions</p>
          {isLoading ? (
            <p className="text-2xl font-bold text-slate-300">...</p>
          ) : (
            <p className="text-2xl font-bold text-slate-800">{contactSubmissionCount}</p>
          )}
        </div>
        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <p className="text-xs font-medium text-slate-500">Newsletter subscribers</p>
          {isLoading ? (
            <p className="text-2xl font-bold text-slate-300">...</p>
          ) : (
            <p className="text-2xl font-bold text-slate-800">{newsletterSubscriberCount}</p>
          )}
        </div>
      </div>
    </Card>
  );
};
