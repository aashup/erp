import { useState, useRef } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useAuthStore } from "@/store/authStore";
import { Card, CardContent, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { SlideSelect } from "@/components/ui/SlideSelect";
import { Modal } from "@/components/ui/Modal";
import api from "@/lib/axios";
import { INDIAN_STATES } from "@/lib/constants";
import { companySettingsApi } from "@/api/settings";
import type { User } from "@/types";
import {
  Pencil,
  Database,
  Lock,
  Bot,
  Camera,
  Building2,
} from "lucide-react";
import toast from "react-hot-toast";
import { tr } from "@/i18n";

const companySchema = z.object({
  name: z.string().min(1, tr('Company name is required')),
  gstin: z.string().optional(),
  pan: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  state_code: z.string().optional(),
  pincode: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email(tr('Invalid email')).optional().or(z.literal("")),
});

const profileSchema = z.object({
  name: z.string().min(1, tr('Name is required')),
  email: z.string().email(tr('Invalid email')),
  phone: z.string().optional(),
});

const ocrSchema = z.object({
  ocr_provider: z.string().min(1, tr('Provider is required')),
  ocr_api_key: z.string().min(1, tr('API key is required')),
  ocr_model: z.string().min(1, tr('Model is required')),
});

type OcrForm = z.infer<typeof ocrSchema>;

const passwordSchema = z
  .object({
    current_password: z.string().min(1, tr('Current password is required')),
    password: z.string().min(8, tr('Min 8 characters')),
    password_confirmation: z.string().min(1, tr('Confirm your password')),
  })
  .refine((d) => d.password === d.password_confirmation, {
    message: tr('Passwords do not match'),
    path: ["password_confirmation"],
  });

type CompanyForm = z.infer<typeof companySchema>;
type ProfileForm = z.infer<typeof profileSchema>;
type PasswordForm = z.infer<typeof passwordSchema>;

export default function Settings() {
  usePageTitle(tr('Settings'));
  const { user, updateUser } = useAuthStore();
  const queryClient = useQueryClient();
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");

  const logoInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const { data: companySettings } = useQuery({
    queryKey: ["company-settings"],
    queryFn: () => companySettingsApi.get(),
    select: (res) => res.data.data,
  });

  const defaultGroupsLoaded = companySettings?.default_groups_loaded ?? null;

  const loadDefaultsMutation = useMutation({
    mutationFn: (preset: "tally" | "marg") =>
      api.post("/accounting-groups/load-defaults", { preset }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["company-settings"] });
      queryClient.invalidateQueries({ queryKey: ["accounting-groups"] });
      toast.success(res.data.message || tr('Default groups loaded successfully'));
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message || tr('Failed to load default groups'),
      );
    },
  });

  // Company form
  const companyForm = useForm<CompanyForm>({
    resolver: zodResolver(companySchema),
  });
  const companyMutation = useMutation({
    mutationFn: (data: CompanyForm) =>
      api.put(`/companies/${user?.company?.id}`, data),
    onSuccess: (res) => {
      if (user) {
        updateUser({ ...user, company: res.data.data ?? res.data } as User);
      }
      setShowCompanyModal(false);
      setSuccessMsg(tr('Company updated successfully'));
      setTimeout(() => setSuccessMsg(""), 3000);
    },
  });

  // Profile form
  const profileForm = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
  });
  const profileMutation = useMutation({
    mutationFn: (data: ProfileForm) => api.put("/auth/profile", data),
    onSuccess: (res) => {
      if (user) {
        const updated = res.data.data ?? res.data;
        updateUser({ ...user, ...updated } as User);
      }
      setShowProfileModal(false);
      setSuccessMsg(tr('Profile updated successfully'));
      setTimeout(() => setSuccessMsg(""), 3000);
    },
  });

  // Password form
  const passwordForm = useForm<PasswordForm>({
    resolver: zodResolver(passwordSchema),
  });
  const passwordMutation = useMutation({
    mutationFn: (data: PasswordForm) => api.put("/auth/password", data),
    onSuccess: () => {
      setShowPasswordModal(false);
      passwordForm.reset();
      setSuccessMsg(tr('Password changed successfully'));
      setTimeout(() => setSuccessMsg(""), 3000);
    },
  });

  // OCR / AI settings form
  const ocrForm = useForm<OcrForm>({
    resolver: zodResolver(ocrSchema),
    defaultValues: { ocr_provider: 'openai', ocr_api_key: '', ocr_model: 'gpt-4o' },
  });
  const ocrMutation = useMutation({
    mutationFn: (data: OcrForm) =>
      companySettingsApi.update({
        ocr_provider: data.ocr_provider,
        ocr_api_key: data.ocr_api_key,
        ocr_model: data.ocr_model,
      }),
    onSuccess: (res) => {
      // Directly set the cache with the fresh response so the card
      // reflects the new values instantly (no extra network round-trip)
      queryClient.setQueryData(["company-settings"], res);
      setShowOcrModal(false);
      toast.success(tr('AI / OCR settings saved'));
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.message || tr('Failed to save OCR settings'));
    },
  });

  // Logo upload
  const logoMutation = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("logo", file);
      return api.post(`/companies/${user?.company?.id}/logo`, fd);
    },
    onSuccess: (res) => {
      const updatedCompany = res.data.data ?? res.data;
      if (user) updateUser({ ...user, company: updatedCompany });
      toast.success(tr('Logo updated'));
    },
    onError: () => toast.error(tr('Failed to upload logo')),
  });

  // Avatar upload
  const avatarMutation = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("avatar", file);
      return api.post("/auth/profile/avatar", fd);
    },
    onSuccess: (res) => {
      const updated = res.data.data ?? res.data;
      if (user) updateUser({ ...user, ...updated });
      toast.success(tr('Profile photo updated'));
    },
    onError: () => toast.error(tr('Failed to upload photo')),
  });

  const openOcrEdit = () => {
    ocrForm.reset({
      ocr_provider: (companySettings?.ocr_provider as string) ?? "openai",
      ocr_api_key: (companySettings?.ocr_api_key as string) ?? "",
      ocr_model: (companySettings?.ocr_model as string) ?? "gpt-4o",
    });
    setShowOcrModal(true);
  };

  const ocrApiKey = (companySettings?.ocr_api_key as string) ?? "";
  const ocrModel = (companySettings?.ocr_model as string) ?? "";

  const openCompanyEdit = () => {
    companyForm.reset({
      name: user?.company?.name ?? "",
      gstin: user?.company?.gstin ?? "",
      pan: user?.company?.pan ?? "",
      address: user?.company?.address ?? "",
      city: user?.company?.city ?? "",
      state: user?.company?.state ?? "",
      state_code: user?.company?.state_code ?? "",
      pincode: user?.company?.pincode ?? "",
      phone: user?.company?.phone ?? "",
      email: user?.company?.email ?? "",
    });
    setShowCompanyModal(true);
  };

  const openProfileEdit = () => {
    profileForm.reset({
      name: user?.name ?? "",
      email: user?.email ?? "",
      phone: user?.phone ?? "",
    });
    setShowProfileModal(true);
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
        {tr('Settings')}
      </h1>

      {successMsg && (
        <div className="rounded-lg bg-green-50 p-3 text-sm text-green-700 dark:bg-green-900/20 dark:text-green-400">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Company Info */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{tr('Company Info')}</h3>
              <button
                onClick={openCompanyEdit}
                className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <Pencil className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Company logo upload */}
            <div className="mb-4 flex items-center gap-4">
              <div className="group relative">
                {user?.company?.logo_url ? (
                  <img
                    src={user.company.logo_url}
                    alt={tr('Company logo')}
                    className="h-16 w-40 rounded-lg border border-gray-200 object-contain dark:border-gray-600"
                  />
                ) : (
                  <div className="flex h-16 w-40 items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 dark:border-gray-600 dark:bg-gray-700">
                    <Building2 className="h-7 w-7 text-gray-400 dark:text-gray-500" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={logoMutation.isPending}
                  className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/0 opacity-0 transition-all group-hover:bg-black/30 group-hover:opacity-100 disabled:cursor-not-allowed"
                  title={tr('Change company logo')}
                >
                  {logoMutation.isPending ? (
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : (
                    <Camera className="h-6 w-6 text-white drop-shadow" />
                  )}
                </button>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) logoMutation.mutate(file);
                    e.target.value = "";
                  }}
                />
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500">
                {tr('Hover to change logo')}
              </p>
            </div>

            <dl className="space-y-3">
              {[
                [tr('Company'), user?.company?.name],
                ["GSTIN", user?.company?.gstin],
                ["PAN", user?.company?.pan],
                [tr('State'), user?.company?.state],
                [tr('State Code'), user?.company?.state_code],
                [tr('City'), user?.company?.city],
                [tr('Address'), user?.company?.address],
                [tr('Phone'), user?.company?.phone],
                [tr('Email'), user?.company?.email],
              ].map(([label, val]) => (
                <div key={label as string} className="flex justify-between">
                  <dt className="text-sm text-gray-500">{label}</dt>
                  <dd className="text-sm font-medium">
                    {(val as string) || "—"}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        {/* Profile */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{tr('Your Profile')}</h3>
              <button
                onClick={openProfileEdit}
                className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <Pencil className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Avatar upload */}
            <div className="mb-4 flex items-center gap-4">
              <div className="group relative">
                {user?.profile_image_url ? (
                  <img
                    src={user.profile_image_url}
                    alt={user.name}
                    className="h-20 w-20 rounded-full object-cover ring-2 ring-gray-200 dark:ring-gray-600"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-100 ring-2 ring-gray-200 dark:bg-primary-900 dark:ring-gray-600">
                    <span className="text-2xl font-semibold text-primary-700 dark:text-primary-300">
                      {user?.name?.charAt(0).toUpperCase() ?? "?"}
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={avatarMutation.isPending}
                  className="absolute inset-0 flex items-center justify-center rounded-full bg-black/0 opacity-0 transition-all group-hover:bg-black/40 group-hover:opacity-100 disabled:cursor-not-allowed"
                  title={tr('Change profile photo')}
                >
                  {avatarMutation.isPending ? (
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : (
                    <Camera className="h-5 w-5 text-white drop-shadow" />
                  )}
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) avatarMutation.mutate(file);
                    e.target.value = "";
                  }}
                />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{user?.name}</p>
                <p className="text-xs capitalize text-gray-500 dark:text-gray-400">{user?.role}</p>
              </div>
            </div>

            <dl className="space-y-3">
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('Name')}</dt>
                <dd className="text-sm font-medium">{user?.name}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('Email')}</dt>
                <dd className="text-sm font-medium">{user?.email}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('Phone')}</dt>
                <dd className="text-sm font-medium">{user?.phone ?? "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('Role')}</dt>
                <dd>
                  <Badge variant="info">{user?.role}</Badge>
                </dd>
              </div>
            </dl>
            <div className="mt-4 pt-4 border-t">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  passwordForm.reset();
                  setShowPasswordModal(true);
                }}
              >
                {tr('Change Password')}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Default Account Groups */}
        <Card>
          <CardHeader>
            <h3 className="text-lg font-semibold">{tr('Default Account Groups')}</h3>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
              {tr('Load a predefined chart of accounts group structure. This can be done only once and cannot be changed afterwards.')}
            </p>

            {defaultGroupsLoaded ? (
              <div className="rounded-lg border-2 border-green-200 bg-green-50 p-4 dark:border-green-800 dark:bg-green-900/20">
                <div className="flex items-center gap-3">
                  <Lock className="h-5 w-5 text-green-600 dark:text-green-400" />
                  <div>
                    <p className="text-sm font-medium text-green-800 dark:text-green-300">
                      {defaultGroupsLoaded === "tally"
                        ? tr('TallyPrime')
                        : tr('Marg ERP')}{" "}
                      {tr('groups loaded')}
                    </p>
                    <p className="mt-0.5 text-xs text-green-600 dark:text-green-400">
                      {tr('Default account groups have already been configured.')}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  onClick={() => {
                    if (
                      confirm(
                        tr('Load TallyPrime default groups? This action cannot be undone.'),
                      )
                    ) {
                      loadDefaultsMutation.mutate("tally");
                    }
                  }}
                  disabled={loadDefaultsMutation.isPending}
                  className="flex flex-col items-center gap-3 rounded-lg border-2 border-gray-200 p-5 transition-all hover:border-blue-400 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:hover:border-blue-500 dark:hover:bg-blue-900/20"
                >
                  <Database className="h-8 w-8 text-blue-600 dark:text-blue-400" />
                  <div className="text-center">
                    <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {tr('TallyPrime')}
                    </span>
                    <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">
                      {tr('26 groups with hierarchy')}
                    </span>
                  </div>
                  <Badge variant="info">{tr('Standard')}</Badge>
                </button>

                <button
                  onClick={() => {
                    if (
                      confirm(
                        tr('Load Marg ERP default groups? This action cannot be undone.'),
                      )
                    ) {
                      loadDefaultsMutation.mutate("marg");
                    }
                  }}
                  disabled={loadDefaultsMutation.isPending}
                  className="flex flex-col items-center gap-3 rounded-lg border-2 border-gray-200 p-5 transition-all hover:border-orange-400 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:hover:border-orange-500 dark:hover:bg-orange-900/20"
                >
                  <Database className="h-8 w-8 text-orange-600 dark:text-orange-400" />
                  <div className="text-center">
                    <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {tr('Marg ERP')}
                    </span>
                    <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">
                      {tr('13 groups · Pharma / FMCG')}
                    </span>
                  </div>
                  <Badge variant="warning">{tr('Trade-specific')}</Badge>
                </button>
              </div>
            )}

            {loadDefaultsMutation.isPending && (
              <p className="mt-3 text-center text-sm text-gray-500 dark:text-gray-400">
                {tr('Loading groups…')}
              </p>
            )}
          </CardContent>
        </Card>

        {/* AI / OCR Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                <h3 className="text-lg font-semibold">{tr('AI / OCR Settings')}</h3>
              </div>
              <button
                onClick={openOcrEdit}
                className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"
              >
                <Pencil className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
              {tr('Configure your AI provider API key to enable scanning purchase invoices from photos.')}
            </p>
            <dl className="space-y-3">
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('Provider')}</dt>
                <dd>
                  <Badge variant="info">{tr('OpenAI')}</Badge>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('API Key')}</dt>
                <dd className="text-sm font-medium">
                  {ocrApiKey ? (
                    <span className="font-mono tracking-widest">••••••••</span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400">
                      {tr('Not configured')}
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-sm text-gray-500">{tr('Model')}</dt>
                <dd className="text-sm font-medium">
                  {ocrModel || <span className="text-gray-400">—</span>}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      {/* Company Edit Modal */}
      <Modal
        open={showCompanyModal}
        onClose={() => setShowCompanyModal(false)}
        title={tr('Edit Company')}
        size="lg"
      >
        <form
          onSubmit={companyForm.handleSubmit((d) => companyMutation.mutate(d))}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-4">
            <Input
              id="name"
              label={tr('Company Name')}
              error={companyForm.formState.errors.name?.message}
              {...companyForm.register("name")}
            />
            <Input
              id="gstin"
              label={tr('GSTIN')}
              {...companyForm.register("gstin")}
            />
            <Input id="pan" label={tr('PAN')} {...companyForm.register("pan")} />
            <SlideSelect
              name="state_code"
              label={tr('State')}
              placeholder={tr('Select state')}
              panelTitle={tr('Select State')}
              options={INDIAN_STATES}
              value={companyForm.watch("state_code")}
              onChange={(val) =>
                companyForm.setValue("state_code", val, {
                  shouldValidate: true,
                })
              }
            />
            <Input id="city" label={tr('City')} {...companyForm.register("city")} />
            <Input
              id="pincode"
              label={tr('Pincode')}
              {...companyForm.register("pincode")}
            />
            <Input
              id="phone"
              label={tr('Phone')}
              {...companyForm.register("phone")}
            />
            <Input
              id="email"
              label={tr('Email')}
              type="email"
              error={companyForm.formState.errors.email?.message}
              {...companyForm.register("email")}
            />
          </div>
          <Input
            id="address"
            label={tr('Address')}
            {...companyForm.register("address")}
          />
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowCompanyModal(false)}
            >
              {tr('Cancel')}
            </Button>
            <Button type="submit" loading={companyMutation.isPending}>
              {tr('Save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Profile Edit Modal */}
      <Modal
        open={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        title={tr('Edit Profile')}
      >
        <form
          onSubmit={profileForm.handleSubmit((d) => profileMutation.mutate(d))}
          className="space-y-4"
        >
          <Input
            id="name"
            label={tr('Name')}
            error={profileForm.formState.errors.name?.message}
            {...profileForm.register("name")}
          />
          <Input
            id="email"
            label={tr('Email')}
            type="email"
            error={profileForm.formState.errors.email?.message}
            {...profileForm.register("email")}
          />
          <Input id="phone" label={tr('Phone')} {...profileForm.register("phone")} />
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowProfileModal(false)}
            >
              {tr('Cancel')}
            </Button>
            <Button type="submit" loading={profileMutation.isPending}>
              {tr('Save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* AI / OCR Settings Modal */}
      <Modal
        open={showOcrModal}
        onClose={() => setShowOcrModal(false)}
        title={tr('AI / OCR Settings')}
      >
        <form
          onSubmit={ocrForm.handleSubmit((d) => ocrMutation.mutate(d))}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              {tr('Provider')}
            </label>
            <select
              {...ocrForm.register("ocr_provider")}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            >
              <option value="openai">{tr('OpenAI')}</option>
            </select>
          </div>
          <div>
            <Input
              id="ocr_api_key"
              label={tr('API Key')}
              type="password"
              placeholder="sk-..."
              error={ocrForm.formState.errors.ocr_api_key?.message}
              {...ocrForm.register("ocr_api_key")}
            />
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {tr('Stored per-company and visible only to admins. Never exposed in API responses.')}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              {tr('Model')}
            </label>
            <select
              {...ocrForm.register("ocr_model")}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            >
              <option value="gpt-4o">{tr('gpt-4o (Recommended)')}</option>
              <option value="gpt-4-vision-preview">gpt-4-vision-preview</option>
            </select>
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowOcrModal(false)}
            >
              {tr('Cancel')}
            </Button>
            <Button type="submit" loading={ocrMutation.isPending}>
              {tr('Save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Password Modal */}
      <Modal
        open={showPasswordModal}
        onClose={() => setShowPasswordModal(false)}
        title={tr('Change Password')}
      >
        <form
          onSubmit={passwordForm.handleSubmit((d) =>
            passwordMutation.mutate(d),
          )}
          className="space-y-4"
        >
          <Input
            id="current_password"
            label={tr('Current Password')}
            type="password"
            error={passwordForm.formState.errors.current_password?.message}
            {...passwordForm.register("current_password")}
          />
          <Input
            id="password"
            label={tr('New Password')}
            type="password"
            error={passwordForm.formState.errors.password?.message}
            {...passwordForm.register("password")}
          />
          <Input
            id="password_confirmation"
            label={tr('Confirm Password')}
            type="password"
            error={passwordForm.formState.errors.password_confirmation?.message}
            {...passwordForm.register("password_confirmation")}
          />
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowPasswordModal(false)}
            >
              {tr('Cancel')}
            </Button>
            <Button type="submit" loading={passwordMutation.isPending}>
              {tr('Change Password')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
