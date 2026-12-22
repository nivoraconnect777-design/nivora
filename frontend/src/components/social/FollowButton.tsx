import { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { useThemeStore } from '../../stores/themeStore';
import { useAuthStore } from '../../stores/authStore';
import toast from 'react-hot-toast';
import api from '../../lib/api';

interface FollowButtonProps {
  userId: string;
  initialIsFollowing?: boolean;
  initialIsFollowedBy?: boolean;
  onFollowChange?: (isFollowing: boolean) => void;
  size?: 'sm' | 'md' | 'lg';
  showIcon?: boolean;
}

export default function FollowButton({
  userId,
  initialIsFollowing = false,
  initialIsFollowedBy = false,
  onFollowChange,
  size = 'md',
}: FollowButtonProps) {
  const { isDark } = useThemeStore();
  const { user } = useAuthStore();
  const [isFollowing, setIsFollowing] = useState(initialIsFollowing);
  const [isFollowedBy, setIsFollowedBy] = useState(initialIsFollowedBy);
  const [isCheckingStatus, setIsCheckingStatus] = useState(Boolean(user && user.id !== userId));
  const isPendingRef = useRef(false);

  // Sync initial follow status from backend (supports Following / Follow Back / Follow)
  useEffect(() => {
    let cancelled = false;

    const checkFollowStatus = async () => {
      if (!user || user.id === userId) {
        if (!cancelled) setIsCheckingStatus(false);
        return;
      }

      try {
        const response = await api.get(`/api/users/${userId}/follow-status`);
        if (!cancelled) {
          setIsFollowing(Boolean(response.data.data?.isFollowing));
          setIsFollowedBy(Boolean(response.data.data?.isFollowedBy));
        }
      } catch (error) {
        console.error('Failed to check follow status:', error);
      } finally {
        if (!cancelled) setIsCheckingStatus(false);
      }
    };

    checkFollowStatus();
    return () => {
      cancelled = true;
    };
  }, [userId, user]);

  // Don't show follow button for own profile
  if (user?.id === userId) {
    return null;
  }

  const handleFollowToggle = async () => {
    if (!user) {
      toast.error('Please log in to follow users');
      window.location.href = '/login';
      return;
    }

    if (isPendingRef.current) return;

    const prevIsFollowing = isFollowing;
    const nextIsFollowing = !prevIsFollowing;

    // Instant optimistic toggle (no loading spinner)
    isPendingRef.current = true;
    setIsFollowing(nextIsFollowing);
    onFollowChange?.(nextIsFollowing);

    try {
      if (prevIsFollowing) {
        await api.delete(`/api/users/${userId}/follow`);
      } else {
        await api.post(`/api/users/${userId}/follow`);
      }
    } catch (error: any) {
      console.error('Follow toggle error:', error);

      // Revert UI cleanly on failure
      setIsFollowing(prevIsFollowing);
      onFollowChange?.(prevIsFollowing);

      if (error.response?.status === 401) {
        toast.error('Please log in to follow users');
        window.location.href = '/login';
      } else {
        toast.error(error.response?.data?.error?.message || 'Failed to update follow status');
      }
    } finally {
      isPendingRef.current = false;
    }
  };

  const sizeClasses = {
    sm: 'px-3 py-1.5 text-sm',
    md: 'px-4 py-2 text-sm md:text-base',
    lg: 'px-6 py-3 text-lg',
  };

  const label = isFollowing ? 'Following' : isFollowedBy ? 'Follow Back' : 'Follow';

  return (
    <motion.button
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.96 }}
      onClick={handleFollowToggle}
      disabled={isCheckingStatus}
      className={`
        ${sizeClasses[size]}
        rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0
        ${isCheckingStatus ? 'opacity-70 cursor-default' : 'cursor-pointer'}
        ${
          isFollowing
            ? isDark
              ? 'bg-gray-700 text-white hover:bg-gray-600'
              : 'bg-gray-200 text-gray-900 hover:bg-gray-300'
            : 'bg-gradient-to-r from-blue-600 to-purple-600 text-white hover:from-blue-700 hover:to-purple-700'
        }
      `}
    >
      {label}
    </motion.button>
  );
}
