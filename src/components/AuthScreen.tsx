import React from 'react';
import { Hash, Lock, MessageSquare, Moon, Sun, UserPlus } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  onSignIn: () => void;
  signingIn: boolean;
  error: string | null;
  pendingInviteCode: string | null;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onSignIn,
  signingIn,
  error,
  pendingInviteCode,
  isDark,
  onToggleTheme,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100">
      <header className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-white/[0.08]">
        <div className="flex items-center gap-3 shrink-0">
          <img
            src="/icon.svg"
            alt="شعار مجلس"
            className="h-9 w-9 rounded-xl shrink-0"
          />
          <span className="font-display text-xl font-bold tracking-tight whitespace-nowrap">
            مجلس
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع المظلم'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#12161F] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-7 flex flex-col justify-center space-y-6">
            {pendingInviteCode && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-sm text-indigo-700 dark:text-indigo-300">
                لديك رابط دعوة للانضمام إلى سيرفر (<span className="font-mono">{pendingInviteCode}</span>). سجّل الدخول للمتابعة والانضمام مباشرة.
              </div>
            )}

            <h1 className="font-display text-3xl sm:text-4xl font-bold leading-tight text-balance text-slate-900 dark:text-white">
              مساحتك العربية للدردشة الفورية وإدارة السيرفرات
            </h1>

            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              أنشئ سيرفرك الخاص خلال ثوانٍ، نظّم النقاشات في قنوات نصية، ادعُ أصدقاءك برابط مباشر، وتواصل برسائل لحظية محمية بقواعد أمان صارمة.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
                  <Hash className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-bold mb-1">سيرفرات وقنوات منظمة</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  أنشئ قنوات نصية متعددة لكل موضوع مع مزامنة فورية للرسائل.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
                  <UserPlus className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-bold mb-1">دعوة الأصدقاء برابط</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  شارك رابط دعوة خاص ليتمكن أصدقاؤك من الانضمام بضغطة واحدة.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-bold mb-1">صلاحيات كاملة للمالك</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  يتحكم صاحب السيرفر بحذف الرسائل وطرد الأعضاء وإدارة القنوات.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] p-4">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-500">
                  <Lock className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-bold mb-1">خصوصية معزولة لكل سيرفر</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  قواعد أمان Firestore تمنع قراءة أي رسالة لغير أعضاء السيرفر.
                </p>
              </div>
            </div>
          </section>

          <section className="lg:col-span-5 flex flex-col justify-center rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12161F] p-8">
            <div className="mb-6">
              <h2 className="font-display text-2xl font-bold mb-2">ابدأ المحادثة الآن</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                سجّل الدخول بحساب Google للوصول إلى سيرفراتك أو إنشاء سيرفرك الأول.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-3 rounded-xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer min-h-[48px]"
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                />
              </svg>
              <span>{signingIn ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول بحساب Google'}</span>
            </button>

            <div className="mt-6 pt-6 border-t border-slate-200 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span>واجهة عربية من اليمين لليسار</span>
              <span aria-hidden="true">·</span>
              <span>قابل للتثبيت على الهاتف</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
