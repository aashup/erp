<?php

namespace App\Models;

use App\Traits\BelongsToCompany;
use App\Traits\HasSyncColumns;
use App\Traits\HasUuid;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A code printed on an item's pack. A code belongs to one item in a company. */
class ItemBarcode extends Model
{
    use BelongsToCompany, HasSyncColumns, HasUuid, SoftDeletes;

    protected $fillable = [
        'item_id',
        'barcode',
        'unit', // the pack it is printed on, or null when not known
    ];

    protected function barcode(): Attribute
    {
        return Attribute::make(set: fn (string $value) => self::normalize($value));
    }

    /**
     * The same product number is read with 12, 13 or 14 digits depending on the code and the
     * scanner. Keep in step with normalizeCode() in mobile/lib/scan.ts.
     */
    public static function normalize(string $code): string
    {
        $code = trim($code);
        if (preg_match('/^0{6}(\d{8})$/', $code, $m)) {
            return $m[1];
        }

        return preg_replace('/^0{1,2}(?=\d{12}$)|^0(?=\d{13}$)/', '', $code);
    }

    public function item()
    {
        return $this->belongsTo(Item::class);
    }
}
