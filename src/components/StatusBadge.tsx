import React from 'react';

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md';
}

export function StatusBadge({ status, size = 'md' }: StatusBadgeProps) {
  let bg = 'bg-gray-100 text-gray-800 border-gray-300';
  let dot = 'bg-gray-400';

  switch (status?.toUpperCase()) {
    case 'SUBMITTED':
      bg = 'bg-blue-50 text-blue-700 border-blue-200';
      dot = 'bg-blue-500';
      break;
    case 'APPROVED':
    case 'INVOICED':
      bg = 'bg-indigo-50 text-indigo-700 border-indigo-200';
      dot = 'bg-indigo-500';
      break;
    case 'PENDING_STOCK':
      bg = 'bg-amber-50 text-amber-800 border-amber-300 font-semibold';
      dot = 'bg-amber-500 animate-pulse';
      break;
    case 'DISPATCHED':
    case 'POSTED':
    case 'COMPLETED':
    case 'SYNCED':
      bg = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      dot = 'bg-emerald-500';
      break;
    case 'CANCELLED':
    case 'FAILED':
      bg = 'bg-rose-50 text-rose-700 border-rose-200';
      dot = 'bg-rose-500';
      break;
    case 'CREDITED':
      bg = 'bg-purple-50 text-purple-700 border-purple-200';
      dot = 'bg-purple-500';
      break;
    case 'PENDING_SYNC':
      bg = 'bg-yellow-50 text-yellow-800 border-yellow-300';
      dot = 'bg-yellow-500 animate-pulse';
      break;
  }

  const padding = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs';

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border ${bg} ${padding} font-medium`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {status.replace('_', ' ')}
    </span>
  );
}
