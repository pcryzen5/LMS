import { BookOpen, Menu, X } from 'lucide-react';
import React, { useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { useAuth } from '../context/AuthContext';

export const PublicLayout: React.FC = () => {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="flex flex-col min-h-screen glass-canvas">
      {/* Header */}
      <header className="sticky top-0 z-40 glass-elevated border-b border-[var(--glass-border)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[image:var(--gradient-brand)] text-white shadow-sm shadow-brandTeal-600/25">
                <BookOpen className="h-5 w-5" />
              </div>
              <span className="font-display font-bold text-lg text-ink-primary tracking-tight">
                LearnSphere
              </span>
            </Link>

            {/* Auth Actions */}
            <div className="hidden md:flex items-center gap-3">
              {user ? (
                <Link to="/dashboard">
                  <Button variant="gradient" size="sm">Go to Dashboard</Button>
                </Link>
              ) : (
                <Link to="/login">
                  <Button variant="glass" size="sm">
                    Sign In
                  </Button>
                </Link>
              )}
            </div>

            {/* Mobile menu button */}
            <div className="md:hidden flex items-center">
              <button
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="p-2 rounded-lg text-ink-secondary hover:bg-white/70 focus:outline-none"
                aria-label="Toggle menu"
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-b border-[var(--glass-border)] glass-elevated px-4 pt-2 pb-4 space-y-3">
            <div className="flex flex-col gap-2">
              {user ? (
                <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)}>
                  <Button variant="gradient" className="w-full">Go to Dashboard</Button>
                </Link>
              ) : (
                <Link to="/login" onClick={() => setMobileMenuOpen(false)}>
                  <Button variant="outline" className="w-full">
                    Sign In
                  </Button>
                </Link>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--glass-border)] glass-surface py-10 text-sm text-ink-muted">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[image:var(--gradient-brand)] text-white shadow-glass-sm">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="font-display font-semibold text-ink-primary">LearnSphere</span>
            <span className="text-ink-subtle">|</span>
            <span>Multi-Tenant Educational SaaS</span>
          </div>
          <div className="flex gap-6">
            <Link to="/login" className="hover:text-brandBlue-700 transition-colors">
              Sign In
            </Link>
          </div>
          <p>© {new Date().getFullYear()} LearnSphere. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
};
