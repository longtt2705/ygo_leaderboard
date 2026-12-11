'use client';

import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { AdminLogin } from './AdminLogin';

interface ProtectedRouteProps {
    children: React.ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
    const { currentUser, loading, isAdmin } = useAuth();

    if (loading) {
        return (
            <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
                    <p className="text-slate-400">Loading...</p>
                </div>
            </div>
        );
    }

    if (!currentUser) {
        return <AdminLogin />;
    }

    if (!isAdmin) {
        return <main className="duel-page p-8">
            <h1 className="duel-heading text-2xl">Administrator access required</h1>
            <Link className="mt-4 inline-block underline" href="/">Back to leaderboard</Link>
        </main>;
    }

    return <>{children}</>;
} 