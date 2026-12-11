'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
    User,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    GoogleAuthProvider,
    signInWithPopup
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';

interface AuthContextType {
    currentUser: User | null;
    isAdmin: boolean;
    loading: boolean;
    login: (email: string, password: string) => Promise<void>;
    loginWithGoogle: () => Promise<void>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}

interface AuthProviderProps {
    children: React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [isAdmin, setIsAdmin] = useState(false);
    const [loading, setLoading] = useState(true);

    const login = async (email: string, password: string) => {
        await signInWithEmailAndPassword(auth, email, password);
    };



    const loginWithGoogle = async () => {
        const provider = new GoogleAuthProvider();
        await signInWithPopup(auth, provider);
    };

    const logout = async () => {
        await signOut(auth);
    };

    useEffect(() => {
        let stopRoleCheck: (() => void) | undefined;
        const unsubscribe = onAuthStateChanged(auth, user => {
            stopRoleCheck?.();
            setCurrentUser(user);
            setIsAdmin(false);
            setLoading(Boolean(user));
            if (!user) return;

            stopRoleCheck = onSnapshot(doc(db, 'admins', user.uid), { includeMetadataChanges: true }, snapshot => {
                if (auth.currentUser?.uid !== user.uid) return;
                setIsAdmin(!snapshot.metadata.fromCache && snapshot.exists());
                setLoading(false);
            }, () => {
                if (auth.currentUser?.uid !== user.uid) return;
                setIsAdmin(false);
                setLoading(false);
            });
        });
        return () => { stopRoleCheck?.(); unsubscribe(); };
    }, []);

    const value: AuthContextType = {
        currentUser,
        isAdmin,
        loading,
        login,
        loginWithGoogle,
        logout
    };

    return (
        <AuthContext.Provider value={value}>
            {!loading && children}
        </AuthContext.Provider>
    );
} 