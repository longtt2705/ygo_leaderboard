'use client';

import { useRef, useState } from 'react';
import { Upload, Image as ImageIcon, Loader2 } from 'lucide-react';
import { uploadImageToCloudinary, validateImageFile } from '@/lib/cloudinary';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';

interface ImageUploadProps {
    currentImageUrl?: string;
    onImageChange: (imageUrl: string) => void;
    onUploadingChange?: (uploading: boolean) => void;
    className?: string;
    size?: 'sm' | 'md' | 'lg';
    variant?: 'avatar' | 'background';
    disabled?: boolean;
}

export function ImageUpload({
    currentImageUrl, onImageChange, onUploadingChange, className = '', size = 'md', variant = 'avatar', disabled,
}: ImageUploadProps) {
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const fileInput = useRef<HTMLInputElement>(null);
    const background = variant === 'background';
    const previewUrl = background && !currentImageUrl?.startsWith('https://') ? undefined : currentImageUrl;
    const sizeClass = background ? 'h-16 w-28' : { sm: 'h-16 w-16', md: 'h-24 w-24', lg: 'h-32 w-32' }[size];

    async function handleFileSelect(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        const validation = validateImageFile(file);
        if (!validation.isValid) {
            setError(validation.error || 'Invalid file');
            return;
        }
        setError('');
        setUploading(true);
        onUploadingChange?.(true);
        try {
            onImageChange(await uploadImageToCloudinary(file));
        } catch {
            setError('Could not upload the image. Please try again.');
        } finally {
            setUploading(false);
            onUploadingChange?.(false);
        }
    }

    return (
        <div className={'space-y-2 ' + className}>
            <div className="flex flex-wrap items-center gap-4">
                <Avatar className={sizeClass + ' border border-slate-500 ' + (background ? 'rounded-md' : '')}>
                    <AvatarImage src={previewUrl || undefined} alt={background ? 'Card background preview' : 'Avatar preview'} className="h-full w-full object-cover" />
                    <AvatarFallback className={'bg-slate-800 text-slate-400 ' + (background ? 'rounded-md' : '')}>
                        <ImageIcon className="h-6 w-6" />
                    </AvatarFallback>
                </Avatar>
                <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading || disabled}
                            className="inline-flex items-center gap-2 rounded-md border border-slate-500 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50">
                            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            {uploading ? 'Uploading…' : background ? 'Upload background' : currentImageUrl ? 'Change image' : 'Upload image'}
                        </button>
                        {currentImageUrl && (
                            <button type="button" disabled={uploading || disabled} onClick={() => { setError(''); onImageChange(''); }}
                                className="rounded-md px-3 py-2 text-sm text-slate-200 hover:bg-slate-700">
                                {background ? 'Clear background' : 'Remove'}
                            </button>
                        )}
                    </div>
                    <p className="text-xs text-slate-400">JPEG, PNG or WebP, up to 5 MB</p>
                </div>
            </div>
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileSelect} className="hidden" />
        </div>
    );
}
