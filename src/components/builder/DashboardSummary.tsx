'use client';

import React from 'react';

interface Props {
  productCount: number;
  contactSubmissionCount: number;
  isLoading: boolean;
}

export const DashboardSummary = ({ productCount, contactSubmissionCount, isLoading }: Props) => {
  return (
    <div className="p-6 bg-white rounded-2xl shadow-sm border border-slate-200 h-fit">
      <h3 className="font-bold text-slate-800 mb-4">Dashboard</h3>

      <div className="grid grid-cols-2 gap-3">
        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
          <p className="text-xs font-medium text-slate-500">Products</p>
          {isLoading ? (
            <p className="text-2xl font-bold text-slate-300">...</p>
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
      </div>
    </div>
  );
};
