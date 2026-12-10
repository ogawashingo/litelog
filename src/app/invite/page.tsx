// src/app/invite/page.tsx
// 招待リンク受諾＆初回パスワード・2要素認証セットアップ画面
"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { useUser } from "@/components/UserContext";
import LitelogMark from "@/components/LitelogMark";

function InviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const { setCurrentUser } = useUser();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteData, setInviteData] = useState<{
    user: {
      id: number;
      login_id: string;
      name: string;
      role: string;
      role_type: string;
      color: string;
    };
    projects: { id: number; key: string; name: string; color: string }[];
    totpSetup: { secret: string; uri: string; qrSvg: string };
  } | null>(null);

  // フォーム状態
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [enable2fa, setEnable2fa] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError("招待トークンが見つかりません。招待リンクのURLをご確認ください。");
      setLoading(false);
      return;
    }

    async function verifyInvite() {
      try {
        const res = await fetch(`/api/invitations/${encodeURIComponent(token!)}`);
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "招待リンクの検証に失敗しました");
          return;
        }
        setInviteData(data);
      } catch (err) {
        console.error("招待取得エラー:", err);
        setError("招待情報の取得に失敗しました");
      } finally {
        setLoading(false);
      }
    }

    verifyInvite();
  }, [token]);

  const handleCopySecret = () => {
    if (!inviteData?.totpSetup.secret) return;
    navigator.clipboard.writeText(inviteData.totpSetup.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (password.length < 6) {
      setSubmitError("パスワードは6文字以上で設定してください");
      return;
    }

    if (password !== confirmPassword) {
      setSubmitError("パスワードが一致しません");
      return;
    }

    if (enable2fa && (!totpCode || totpCode.trim().length !== 6)) {
      setSubmitError("認証アプリに表示されている6桁のコードを入力してください");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/invitations/${encodeURIComponent(token!)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password,
          enable2fa,
          totpSecret: enable2fa ? inviteData?.totpSetup.secret : null,
          totpCode: enable2fa ? totpCode.trim() : null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || "セットアップに失敗しました");
        setSubmitting(false);
        return;
      }

      if (data.user) {
        setCurrentUser(data.user);
      }
      // ダッシュボードへ自動遷移
      router.push("/");
    } catch (err) {
      console.error("招待受諾エラー:", err);
      setSubmitError("セットアップ処理中にエラーが発生しました");
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--min-sidebar-bg)] text-[var(--min-text)] flex items-center justify-center p-4 font-sans">
        <div className="bg-[var(--min-surface)] rounded-md border border-[var(--min-border)] p-8 max-w-sm w-full text-center">
          <p className="text-[var(--min-text-muted)] text-sm">招待リンクを確認中...</p>
        </div>
      </div>
    );
  }

  if (error || !inviteData) {
    return (
      <div className="min-h-screen bg-[var(--min-sidebar-bg)] text-[var(--min-text)] flex items-center justify-center p-4 font-sans">
        <div className="bg-[var(--min-surface)] rounded-md border border-[var(--min-border)] p-6 max-w-sm w-full space-y-4">
          <div className="flex items-center gap-2">
            <LitelogMark className="w-5 h-5 text-[var(--min-text)] shrink-0" />
            <span className="font-semibold text-sm text-[var(--min-text)]">litelog</span>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[var(--min-text)]">
              招待リンクが無効です
            </h2>
            <p className="text-xs text-[var(--min-text-muted)] leading-relaxed">{error}</p>
          </div>
          <button
            onClick={() => router.push("/login")}
            className="w-full py-2 px-4 bg-[var(--min-accent)] hover:bg-[var(--min-accent-hover)] text-[var(--min-accent-fg)] font-medium text-sm rounded-md transition-colors cursor-pointer"
          >
            ログイン画面へ戻る
          </button>
        </div>
      </div>
    );
  }

  const { user, projects, totpSetup } = inviteData;

  return (
    <div className="min-h-screen bg-[var(--min-sidebar-bg)] text-[var(--min-text)] flex items-center justify-center p-4 sm:p-6 py-10 font-sans">
      <div className="bg-[var(--min-surface)] rounded-md border border-[var(--min-border)] max-w-lg w-full overflow-hidden">
        {/* ヘッダーエリア（ミニマル＆フラット） */}
        <div className="px-6 pt-6 pb-5 border-b border-[var(--min-border)]">
          <div className="flex items-center gap-2 mb-3">
            <LitelogMark className="w-5 h-5 text-[var(--min-text)] shrink-0" />
            <span className="font-semibold text-sm tracking-tight text-[var(--min-text)]">
              litelog
            </span>
            <span className="text-xs text-[var(--min-text-subtle)]">/ 初期セットアップ</span>
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--min-text)]">
            ようこそ、{user.name} さん
          </h1>
          <p className="text-xs text-[var(--min-text-muted)] mt-1 leading-relaxed">
            招待リンクの認証が完了しました。パスワードを設定して利用を開始してください。
          </p>
        </div>

        {/* ユーザー情報＆所属案件 */}
        <div className="p-6 space-y-6">
          <div className="px-4 py-3 rounded-md bg-[var(--min-surface-subtle)] border border-[var(--min-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[var(--min-text)] text-sm">{user.name}</div>
              <div className="text-xs text-[var(--min-text-muted)] font-mono mt-0.5">
                ID: {user.login_id}
              </div>
            </div>
            <div className="text-xs text-[var(--min-text-secondary)]">
              {user.role}（{user.role_type === "admin" ? "Admin" : user.role_type === "pmo" ? "PMO" : "一般"}）
            </div>
          </div>

          {projects.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--min-text-muted)]">
                初期参加プロジェクト（{projects.length}件）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {projects.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs bg-[var(--min-surface-subtle)] text-[var(--min-text-secondary)] border border-[var(--min-border-subtle)]"
                  >
                    <span className="font-mono font-semibold text-[11px] text-[var(--min-text)]">
                      {p.key}
                    </span>
                    <span>{p.name}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {submitError && (
            <div className="px-3.5 py-2.5 rounded-md border border-[var(--min-danger)] text-[var(--min-danger)] bg-[var(--min-surface-subtle)] text-xs font-medium">
              {submitError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {/* パスワード設定 */}
            <div className="space-y-3.5">
              <h2 className="text-xs font-semibold text-[var(--min-text)]">
                1. パスワードの設定（必須）
              </h2>
              <div>
                <label className="block text-xs font-medium text-[var(--min-text-secondary)] mb-1">
                  新しいパスワード（6文字以上）
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="英数記号を含む安全なパスワード"
                    className="w-full px-3 py-2 pr-10 text-sm rounded-md border border-[var(--min-border)] bg-[var(--min-surface)] text-[var(--min-text)] focus:outline-hidden focus:border-[var(--min-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--min-text-muted)] hover:text-[var(--min-text)] transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--min-text-secondary)] mb-1">
                  パスワードの確認（再入力）
                </label>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="もう一度同じパスワードを入力"
                  className="w-full px-3 py-2 text-sm rounded-md border border-[var(--min-border)] bg-[var(--min-surface)] text-[var(--min-text)] focus:outline-hidden focus:border-[var(--min-text)]"
                />
              </div>
            </div>

            {/* 2要素認証（TOTP）設定 */}
            <div className="pt-4 border-t border-[var(--min-border-subtle)] space-y-4">
              <label
                htmlFor="enable2fa-check"
                className="flex items-start gap-3 p-3.5 rounded-md bg-[var(--min-surface-subtle)] border border-[var(--min-border-subtle)] cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  id="enable2fa-check"
                  checked={enable2fa}
                  onChange={(e) => setEnable2fa(e.target.checked)}
                  className="mt-0.5 w-4 h-4 cursor-pointer"
                />
                <div>
                  <div className="flex items-center gap-2 font-semibold text-[var(--min-text)] text-xs sm:text-sm">
                    <span>2. 2要素認証（2FA）を有効にする</span>
                    <span className="text-[10px] bg-[var(--min-surface-hover)] text-[var(--min-text-secondary)] font-medium px-1.5 py-0.5 rounded">
                      推奨
                    </span>
                  </div>
                  <div className="text-xs text-[var(--min-text-muted)] mt-0.5 leading-relaxed">
                    認証アプリ（Google Authenticator、1Password 等）でセキュリティを強化します。
                  </div>
                </div>
              </label>

              {enable2fa && (
                <div className="p-4 rounded-md bg-[var(--min-surface-subtle)] border border-[var(--min-border)] space-y-4">
                  <div className="text-xs font-semibold text-[var(--min-text)]">
                    認証アプリでQRコードを読み取ってください
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {/* QRコードはダークモードでもカメラで確実に読めるよう白背景を維持 */}
                    <div
                      className="w-40 h-40 flex items-center justify-center p-2 bg-white rounded-md border border-[var(--min-border)] shrink-0"
                      dangerouslySetInnerHTML={{ __html: totpSetup.qrSvg }}
                    />
                    <div className="space-y-2 text-xs text-[var(--min-text-muted)] flex-1">
                      <p className="leading-relaxed">
                        認証アプリまたはスマホのカメラで左のQRコードを読み取ってください。
                      </p>
                      <div>
                        <div className="text-[11px] text-[var(--min-text-subtle)] mb-1">
                          読み取れない場合の秘密鍵コード
                        </div>
                        <div className="flex items-center gap-1.5 bg-[var(--min-surface)] border border-[var(--min-border)] px-2.5 py-1.5 rounded font-mono text-[11px] text-[var(--min-text)] break-all select-all">
                          <span>{totpSetup.secret}</span>
                          <button
                            type="button"
                            onClick={handleCopySecret}
                            className="ml-auto p-1 text-[var(--min-text-muted)] hover:text-[var(--min-text)] transition-colors shrink-0 cursor-pointer"
                            title="秘密鍵をコピー"
                          >
                            {copiedSecret ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--min-text-secondary)] mb-1">
                      認証アプリに表示された6桁のコード
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                      placeholder="123456"
                      className="w-full sm:w-44 px-3 py-2 text-center text-lg font-mono tracking-widest font-semibold rounded-md border border-[var(--min-border)] bg-[var(--min-surface)] text-[var(--min-text)] focus:outline-hidden focus:border-[var(--min-text)]"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-5 bg-[var(--min-accent)] hover:bg-[var(--min-accent-hover)] text-[var(--min-accent-fg)] font-semibold text-sm rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting ? "セットアップ中..." : "設定を完了して利用を開始する"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--min-sidebar-bg)] text-[var(--min-text-muted)] flex items-center justify-center p-4 text-sm">
          読み込み中...
        </div>
      }
    >
      <InviteContent />
    </Suspense>
  );
}
