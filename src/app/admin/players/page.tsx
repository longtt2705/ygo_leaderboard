'use client';

import { useRef, useState, useEffect } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { subscribeToPlayers, getPlayer, getPlayerRating, recalculateRankings, deletePlayer, getAllLocals, playerSaveError } from '@/lib/firebaseService';
import { Player, PlayerDeck, Local } from '@/types';
import { PLACEMENT_MATCHES } from '@/lib/utils';
import { PlayerEditConflict, saveAdminPlayer } from '@/lib/saveAdminPlayer';
import { ArrowLeft, Plus, Edit, Trash2, Search, Users, Save, X } from 'lucide-react';
import Link from 'next/link';
import { UniversalImage } from '@/components/UniversalImage';
import { DeckRosterEditor, useDeckArchetypes } from '@/components/DeckRosterEditor';
import { PlayerBackgroundEditor } from '@/components/PlayerBackgroundEditor';
import { getPlayerDecks, getPrimaryDeck } from '@/lib/decks';
import { ImageUpload } from '@/components/ImageUpload';

export default function PlayersManagementPage() {
    return (
        <ProtectedRoute>
            <PlayersManagement />
        </ProtectedRoute>
    );
}

interface PlayerFormData {
    name: string;
    elo: string;
    wins: string;
    losses: string;
    decks: PlayerDeck[];
    backgroundImageUrl: string;
    backgroundSettings?: Player['backgroundSettings'];
    locals: string[];
    avatar: string;
}

function PlayersManagement() {
    const [players, setPlayers] = useState<Player[]>([]);
    const [locals, setLocals] = useState<Local[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [showForm, setShowForm] = useState(false);
    const archetypes = useDeckArchetypes(showForm);
    const [showRating, setShowRating] = useState(false);
    const [originalElo, setOriginalElo] = useState<number>();
    const [ratingError, setRatingError] = useState(false);
    const formOpener = useRef<HTMLButtonElement | null>(null);
    const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
    const [formData, setFormData] = useState<PlayerFormData>({
        name: '',
        elo: '1200',
        wins: '0',
        losses: '0',
        decks: [],
        backgroundImageUrl: '',
        locals: [],
        avatar: ''
    });
    const [uploading, setUploading] = useState(false);
    const [formLoading, setFormLoading] = useState(false);
    const [conflict, setConflict] = useState(false);
    const [rankError, setRankError] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        let active = true;
        const unsubscribe = subscribeToPlayers(roster => {
            setPlayers(roster);
            setLoading(false);
        }, () => { setLoading(false); setError('Could not load players.'); });
        getAllLocals().then(result => { if (active) setLocals(result); })
            .catch(() => { if (active) setError('Could not load local tournaments.'); });
        return () => { active = false; unsubscribe(); };
    }, []);

    useEffect(() => {
        if (!showRating || !editingPlayer || originalElo !== undefined) return;
        let active = true;
        getPlayerRating(editingPlayer.id).then(rating => {
            if (!active) return;
            if (!rating) { setRatingError(true); return; }
            setOriginalElo(rating.elo);
            setFormData(prev => ({ ...prev, elo: String(rating.elo) }));
        }).catch(() => { if (active) setRatingError(true); });
        return () => { active = false; };
    }, [showRating, editingPlayer, originalElo]);

    const resetRatingDetails = () => {
        setShowRating(false);
        setOriginalElo(undefined);
        setRatingError(false);
    };

    const filteredPlayers = players.filter(player =>
        player.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        getPlayerDecks(player).some(deck => deck.archetypeName.toLowerCase().includes(searchTerm.toLowerCase()))
    );

    const resetForm = () => {
        resetRatingDetails();
        setFormData({
            name: '',
            elo: '1200',
            wins: '0',
            losses: '0',
            decks: [],
            backgroundImageUrl: '',
            locals: [],
            avatar: ''
        });
        setConflict(false);
        setEditingPlayer(null);
        setShowForm(false);
        setError('');
        setSuccess('');
    };

    const handleEdit = (player: Player) => {
        resetRatingDetails();
        setConflict(false);
        setError('');
        setEditingPlayer(player);
        setFormData({
            name: player.name,
            elo: '',
            wins: String(player.wins),
            losses: String(player.losses),
            decks: getPlayerDecks(player),
            backgroundImageUrl: player.backgroundImageUrl || '',
            backgroundSettings: player.backgroundSettings,
            locals: player.locals || [],
            avatar: player.avatar
        });
        setShowForm(true);
    };

    const refreshRanks = async () => {
        setRefreshing(true);
        try {
            await recalculateRankings();
            setRankError(false);
        } catch {
            setRankError(true);
        } finally {
            setRefreshing(false);
        }
    };

    const reloadPlayer = async () => {
        if (!editingPlayer) return;
        setFormLoading(true);
        try {
            const latest = await getPlayer(editingPlayer.id);
            if (!latest) throw new Error('This player has been deleted.');
            handleEdit(latest);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Could not reload the player.');
        } finally {
            setFormLoading(false);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (formLoading || uploading) return;
        try {
            setFormLoading(true);
            setError('');
            const wholeNumber = (value: string) => /^[+-]?\d+$/.test(value.trim()) ? Number(value) : NaN;
            const ranksChanged = await saveAdminPlayer(editingPlayer, {
                ...formData,
                elo: !editingPlayer || originalElo !== undefined ? wholeNumber(formData.elo) : undefined,
                wins: wholeNumber(formData.wins),
                losses: wholeNumber(formData.losses),
            }, originalElo);
            resetForm();
            setSuccess(editingPlayer ? 'Player updated successfully!' : 'Player created successfully!');
            if (ranksChanged) await refreshRanks();
        } catch (error) {
            setConflict(error instanceof PlayerEditConflict);
            setError(playerSaveError(error));
        } finally {
            setFormLoading(false);
        }
    };

    const handleDelete = async (player: Player) => {
        if (!confirm(`Are you sure you want to delete ${player.name}? This action cannot be undone.`)) {
            return;
        }

        try {
            await deletePlayer(player.id);
            setSuccess('Player deleted successfully!');
            await refreshRanks();
        } catch (error) {
            setError(error instanceof Error ? error.message : 'Failed to delete player');
        }
    };

    const handleLocalToggle = (localId: string) => {
        setFormData(prev => ({
            ...prev,
            locals: prev.locals.includes(localId)
                ? prev.locals.filter(id => id !== localId)
                : [...prev.locals, localId]
        }));
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
                    <p className="text-slate-400">Loading players...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
            {/* Background Pattern */}
            <div className="absolute inset-0 opacity-50" style={{
                backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23ffffff' fill-opacity='0.03'%3E%3Ccircle cx='30' cy='30' r='2'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")`
            }} />

            <div className="relative z-10">
                {/* Header */}
                <header className="border-b border-slate-700/50 bg-slate-900/50 backdrop-blur-sm">
                    <div className="mx-auto max-w-7xl px-6 py-6">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                                <Link href="/admin" className="inline-flex items-center gap-2 text-slate-400 hover:text-white transition-colors">
                                    <ArrowLeft className="h-4 w-4" />
                                    Back to Admin
                                </Link>
                                <div className="h-6 w-px bg-slate-600"></div>
                                <h1 className="text-2xl font-bold text-white flex items-center gap-2">
                                    <Users className="h-6 w-6" />
                                    Player Management
                                </h1>
                            </div>
                            <button
                                onClick={event => { formOpener.current = event.currentTarget; setShowForm(true); }}
                                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
                            >
                                <Plus className="h-4 w-4" />
                                Add Player
                            </button>
                        </div>
                    </div>
                </header>

                {/* Main Content */}
                <main className="mx-auto max-w-7xl px-6 py-8">
                    {/* Success/Error Messages */}
                    {success && (
                        <div className="mb-6 p-4 rounded-lg border border-green-500/50 bg-green-500/10">
                            <p className="text-green-400">{success}</p>
                        </div>
                    )}

                    {rankError && (
                        <div role="alert" className="mb-6 rounded-lg border border-amber-500/50 p-4 text-amber-200">
                            The roster change was saved. Standings still need to refresh.
                            <button type="button" disabled={refreshing} onClick={refreshRanks}
                                className="ml-2 underline">{refreshing ? 'Refreshing…' : 'Refresh ranks'}</button>
                        </div>
                    )}

                    {error && !showForm && (
                        <div className="mb-6 p-4 rounded-lg border border-red-500/50 bg-red-500/10">
                            <p className="text-red-400">{error}</p>
                        </div>
                    )}

                    {/* Search Bar */}
                    <div className="mb-6">
                        <div className="relative">
                            <Search className="absolute left-3 top-3 h-5 w-5 text-slate-400" />
                            <input
                                type="text"
                                placeholder="Search players by name or deck..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-3 bg-slate-800/50 border border-slate-600 rounded-lg text-white placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                        </div>
                    </div>

                    {/* Players Table */}
                    <div className="bg-slate-800/50 backdrop-blur-sm border border-slate-700/50 rounded-2xl overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-700/50">
                            <h2 className="text-xl font-bold text-white">
                                Players ({filteredPlayers.length})
                            </h2>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-slate-700/30">
                                    <tr>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">Player</th>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">Rank</th>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">League points</th>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">Record</th>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">Deck</th>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">Locals</th>
                                        <th className="px-6 py-3 text-left text-xs font-medium text-slate-300 uppercase tracking-wider">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-700/50">
                                    {filteredPlayers.map((player) => (
                                        <tr key={player.id} className="hover:bg-slate-700/20">
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <div className="flex items-center">
                                                    <UniversalImage
                                                        className="h-10 w-10 rounded-full"
                                                        src={player.avatar || ''}
                                                        alt={player.name}
                                                        width={40}
                                                        height={40}
                                                        playerName={player.name}
                                                    />
                                                    <div className="ml-4">
                                                        <Link href={'/player/' + player.id} className="text-sm font-medium text-white hover:underline">{player.name}</Link>
                                                        <div className="text-sm text-slate-400">{player.rank ? player.tier : 'Unranked'}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-white">{player.rank > 0 ? `#${player.rank}` : `Placement ${player.totalMatches}/${PLACEMENT_MATCHES}`}</td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-white">{player.rank ? player.lp + ' LP' : '—'}</td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-white">
                                                {player.wins}W {player.losses}L ({player.winRate}%)
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-300">{getPrimaryDeck(player)?.archetypeName || '—'}</td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-300">
                                                {player.locals?.length || 0} locals
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        aria-label={`Edit ${player.name}`}
                                                        onClick={event => { formOpener.current = event.currentTarget; handleEdit(player); }}
                                                        className="text-blue-400 hover:text-blue-300 transition-colors"
                                                    >
                                                        <Edit className="h-4 w-4" />
                                                    </button>
                                                    <button
                                                        aria-label={`Delete ${player.name}`}
                                                        onClick={() => handleDelete(player)}
                                                        className="text-red-400 hover:text-red-300 transition-colors"
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </main>
            </div>

            {/* Player Form Modal */}
            <Dialog.Root open={showForm} onOpenChange={open => { if (!open && !formLoading && !uploading) resetForm(); }}>
                <Dialog.Portal>
                    <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
                    <Dialog.Content aria-describedby={undefined}
                        onEscapeKeyDown={event => {
                            if (event.target instanceof Element && event.target.matches('[role="combobox"][aria-expanded="true"]')) event.preventDefault();
                        }}
                        onCloseAutoFocus={event => { event.preventDefault(); formOpener.current?.focus(); }}
                        className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl bg-slate-800 p-6">
                        <div className="flex items-center justify-between mb-6">
                            <Dialog.Title className="text-xl font-bold text-white">
                                {editingPlayer ? 'Edit Player' : 'Add New Player'}
                            </Dialog.Title>
                            <button
                                aria-label="Close player form" onClick={resetForm} disabled={formLoading || uploading}
                                className="text-slate-400 hover:text-white transition-colors"
                            >
                                <X className="h-6 w-6" />
                            </button>
                        </div>

                        {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
                        {conflict && (
                            <button type="button" onClick={reloadPlayer} disabled={formLoading || uploading}
                                className="mb-4 text-amber-200 underline">Reload player</button>
                        )}
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="edit-player-name" className="block text-sm font-medium text-slate-300 mb-2">
                                        Name *
                                    </label>
                                    <input
                                        type="text"
                                        id="edit-player-name"
                                        value={formData.name}
                                        onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                                        className="w-full px-3 py-2 bg-slate-700/50 border border-slate-600 rounded-lg text-white focus:border-blue-500 focus:outline-none"
                                        required
                                    />
                                </div>

                                <div>
                                    <button type="button" className="text-sm text-amber-200 underline" aria-expanded={showRating}
                                        onClick={() => { setRatingError(false); setShowRating(open => !open); }}>
                                        {showRating ? 'Hide Elo details' : 'View Elo details'}
                                    </button>
                                    {showRating && (ratingError ? <p role="alert">Could not load Elo details.</p> :
                                        editingPlayer && originalElo === undefined ? <p role="status">Loading Elo details…</p> :
                                        <div className="mt-2">
                                            <label htmlFor="edit-player-elo" className="block text-sm text-slate-300">Elo</label>
                                            <input id="edit-player-elo" type="number" step="1" required value={formData.elo}
                                                onChange={e => setFormData(prev => ({ ...prev, elo: e.target.value }))}
                                                className="w-full rounded-lg border border-slate-600 bg-slate-700/50 px-3 py-2 text-white" />
                                        </div>)}
                                </div>

                                <div>
                                    <label htmlFor="edit-player-wins" className="block text-sm font-medium text-slate-300 mb-2">
                                        Wins
                                    </label>
                                    <input
                                        type="number"
                                        id="edit-player-wins"
                                        value={formData.wins}
                                        onChange={(e) => setFormData(prev => ({ ...prev, wins: e.target.value }))}
                                        className="w-full px-3 py-2 bg-slate-700/50 border border-slate-600 rounded-lg text-white focus:border-blue-500 focus:outline-none"
                                        min="0" step="1" required
                                    />
                                </div>

                                <div>
                                    <label htmlFor="edit-player-losses" className="block text-sm font-medium text-slate-300 mb-2">
                                        Losses
                                    </label>
                                    <input
                                        type="number"
                                        id="edit-player-losses"
                                        value={formData.losses}
                                        onChange={(e) => setFormData(prev => ({ ...prev, losses: e.target.value }))}
                                        className="w-full px-3 py-2 bg-slate-700/50 border border-slate-600 rounded-lg text-white focus:border-blue-500 focus:outline-none"
                                        min="0" step="1" required
                                    />
                                </div>
                            </div>

                            <DeckRosterEditor archetypes={archetypes} decks={formData.decks} onChange={decks => setFormData(prev => ({ ...prev, decks }))} disabled={formLoading || uploading} />

                            <div>
                                <label className="block text-sm font-medium text-slate-300 mb-2">
                                    Avatar (optional)
                                </label>
                                <ImageUpload
                                    currentImageUrl={formData.avatar}
                                    onImageChange={(imageUrl) => setFormData(prev => ({ ...prev, avatar: imageUrl }))}
                                    onUploadingChange={setUploading} disabled={uploading || formLoading}
                                    size="md"
                                />
                            </div>

                            <PlayerBackgroundEditor player={formData} archetypes={archetypes}
                                disabled={uploading || formLoading} onUploadingChange={setUploading}
                                onChange={(backgroundImageUrl, backgroundSettings) => setFormData(prev => ({ ...prev, backgroundImageUrl, backgroundSettings }))} />

                            <div>
                                <label className="block text-sm font-medium text-slate-300 mb-2">
                                    Locals
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    {locals.map((local) => (
                                        <label key={local.id} className="flex items-center">
                                            <input
                                                type="checkbox"
                                                checked={formData.locals.includes(local.id)}
                                                onChange={() => handleLocalToggle(local.id)}
                                                className="mr-2"
                                            />
                                            <span className="text-sm text-slate-300">{local.name}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 pt-4">
                                <button
                                    type="button"
                                    onClick={resetForm} disabled={formLoading || uploading}
                                    className="px-4 py-2 text-slate-400 hover:text-white transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={formLoading || uploading}
                                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-600/50 text-white px-4 py-2 rounded-lg transition-colors"
                                >
                                    <Save className="h-4 w-4" />
                                    {formLoading ? 'Saving...' : editingPlayer ? 'Update Player' : 'Create Player'}
                                </button>
                            </div>
                        </form>
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
        </div>
    );
}
