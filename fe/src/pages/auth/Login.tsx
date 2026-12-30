import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { usePageTitle } from '@/hooks/usePageTitle';
import { authApi } from '@/api/auth';
import { useAuthStore } from '@/store/authStore';
import { bootstrapAllData } from '@/lib/sync';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { LanguageSwitch } from '@/components/layout/LanguageSwitch';
import { ServerAddress } from '@/components/layout/ServerAddress';
import { isUnreachable } from '@/lib/connection';
import { tr } from '@/i18n';

const schema = z.object({
  email: z.string().email(tr('Invalid email')),
  password: z.string().min(1, tr('Password is required')),
});

type FormData = z.infer<typeof schema>;

export default function Login() {
  usePageTitle(tr('Login'));
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();
  const [error, setError] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async (data: FormData) => {
    try {
      setError('');
      const res = await authApi.login({
        ...data,
        device_name: navigator.userAgent,
      });
      // Merge permissions from response into user object
      const userWithPermissions = {
        ...res.data.data.user,
        permissions: res.data.data.permissions,
      };
      setAuth(userWithPermissions, res.data.data.token);

      // Bootstrap — download all company data into IndexedDB for offline use
      setIsSyncing(true);
      try {
        await bootstrapAllData();
      } catch {
        // Offline on first login or server error — sync will run automatically when online
      } finally {
        setIsSyncing(false);
      }

      navigate('/');
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { message?: string } } };
      setError(isUnreachable(err)
        ? tr('Cannot reach the server. The first sign-in needs a connection.')
        : axiosErr.response?.data?.message ?? tr('Login failed'));
    }
  };

  const busy = isSubmitting || isSyncing;

  return (
    <Card>
      <CardContent className="pt-6">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white text-center">{tr('Sign In')}</h2>

          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-700 dark:text-red-400">{error}</div>
          )}

          <Input
            id="email"
            label={tr('Email')}
            type="email"
            placeholder="you@company.com"
            error={errors.email?.message}
            {...register('email')}
          />

          <Input
            id="password"
            label={tr('Password')}
            type="password"
            placeholder={tr('Enter password')}
            error={errors.password?.message}
            {...register('password')}
          />

          <Button type="submit" className="w-full" loading={busy}>
            {isSyncing ? tr('Syncing your data…') : tr('Sign In')}
          </Button>

          <p className="text-center text-sm text-gray-500 dark:text-gray-400">
            {tr('Don\'t have an account?')}{' '}
            <Link to="/register" className="text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300 font-medium">
              {tr('Register')}
            </Link>
          </p>
        </form>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-gray-100 pt-3 dark:border-gray-700">
          <LanguageSwitch />
          <ServerAddress />
        </div>
      </CardContent>
    </Card>
  );
}
