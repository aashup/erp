<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\CompanySetting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class CompanySettingController extends Controller
{
    /** Settings never returned in clear text; the API only shows a masked hint. */
    private const SECRET_KEYS = ['ocr_api_key'];

    /** Settings managed by the server only (e.g. voucher numbering counters). */
    private const READ_ONLY_KEYS = [CompanySetting::VOUCHERS_INDEX_KEY];

    /** Settings that payroll users may change without general settings rights. */
    private const PAYROLL_KEYS = ['salary_distribution_percentages'];

    /**
     * Get all settings for the authenticated user's company.
     * Any authenticated user may read (POS, payroll and print flows depend on them),
     * but secret values are masked.
     */
    public function index(Request $request): JsonResponse
    {
        $companyId = $request->user()->company_id;

        return response()->json(['data' => $this->maskSecrets(CompanySetting::getFormattedSettings($companyId))]);
    }

    /**
     * Update (upsert) settings for the authenticated user's company.
     * Accepts: { "settings": { "key1": "value1", "key2": "value2" } }
     */
    public function update(Request $request): JsonResponse
    {
        $request->validate([
            'settings' => 'required|array',
        ]);

        $companyId = $request->user()->company_id;
        $settings = $request->input('settings');

        foreach (array_keys($settings) as $key) {
            if (in_array($key, self::READ_ONLY_KEYS, true)) {
                throw ValidationException::withMessages([
                    "settings.{$key}" => __('This setting cannot be changed directly.'),
                ]);
            }

            in_array($key, self::PAYROLL_KEYS, true)
                ? $this->requireAnyPermission('payroll.edit', 'branch.edit')
                : $this->requireAnyPermission('branch.edit');
        }

        if (array_key_exists('tally_server_url', $settings) && $settings['tally_server_url'] !== null) {
            $request->validate([
                'settings.tally_server_url' => ['url:http,https', 'max:255'],
            ]);
        }

        foreach ($settings as $key => $value) {
            // The client echoes back the masked secret when it was not edited — keep the stored value
            if (in_array($key, self::SECRET_KEYS, true)
                && is_string($value)
                && $value === $this->mask((string) CompanySetting::getValue($companyId, $key, ''))) {
                continue;
            }

            if ($key === CompanySetting::ITEM_UNITS_KEY) {
                $normalizedUnits = CompanySetting::normalizeItemUnits($value);

                if ($normalizedUnits === []) {
                    throw ValidationException::withMessages([
                        'settings.item_units' => __('At least one item unit is required.'),
                    ]);
                }

                CompanySetting::setValue($companyId, $key, $normalizedUnits);

                continue;
            }

            if ($value !== null && (! is_string($value) || mb_strlen($value) > 1000)) {
                throw ValidationException::withMessages([
                    "settings.{$key}" => __('This setting must be a string up to 1000 characters.'),
                ]);
            }

            CompanySetting::setValue($companyId, $key, $value);
        }

        return response()->json([
            'message' => __('Settings updated successfully'),
            'data' => $this->maskSecrets(CompanySetting::getFormattedSettings($companyId)),
        ]);
    }

    private function maskSecrets(array $settings): array
    {
        foreach (self::SECRET_KEYS as $key) {
            if (isset($settings[$key]) && $settings[$key] !== '') {
                $settings[$key] = $this->mask((string) $settings[$key]);
            }
        }

        return $settings;
    }

    /** "sk-abc...wxyz" → "••••••••wxyz" (empty stays empty). */
    private function mask(string $value): string
    {
        if ($value === '') {
            return '';
        }

        return str_repeat('•', 8).mb_substr($value, -4);
    }
}
