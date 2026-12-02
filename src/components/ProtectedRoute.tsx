import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading, isVerified } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0D17] text-[#F8FAFC]">
        <div className="flex items-center gap-3 text-sm text-[#94A3B8]">
          <Loader2 className="h-5 w-5 animate-spin text-[#8B5CF6]" />
          <span>Loading your workspace...</span>
        </div>
      </div>
    );
  }

  if (!user || !isVerified) {
    const redirect = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth?redirect=${redirect}`} replace />;
  }

  return <>{children}</>;
};
