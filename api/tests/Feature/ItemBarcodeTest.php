<?php

namespace Tests\Feature;

use App\Models\Item;
use App\Models\ItemBarcode;
use Laravel\Sanctum\Sanctum;

class ItemBarcodeTest extends OfflineTestCase
{
    private function add(Item $item, string $barcode, ?string $unit = null)
    {
        return $this->postJson("/api/v1/items/{$item->id}/barcodes", compact('barcode', 'unit'));
    }

    private function another(): Item
    {
        return Item::factory()->create(['company_id' => $this->company->id, 'name' => 'Dolo 500']);
    }

    public function test_a_code_is_added_once_however_often_it_is_sent(): void
    {
        $id = $this->add($this->item, ' 8901234567890 ', 'STRIP')->assertSuccessful()->assertJsonPath('data.barcode', '8901234567890')->json('data.id');
        $this->add($this->item, '08901234567890', 'BOX')->assertSuccessful()->assertJsonPath('data.id', $id)->assertJsonPath('data.unit', 'BOX');

        $this->assertSame(1, ItemBarcode::count());
    }

    public function test_product_numbers_are_stored_in_one_form(): void
    {
        foreach (['012345678905' => '012345678905', '0012345678905' => '012345678905', '00012345678905' => '012345678905',
            '18901234567897' => '18901234567897', '00000096385074' => '96385074', '96385074' => '96385074', '00ABC' => '00ABC'] as $read => $stored) {
            $this->assertSame($stored, ItemBarcode::normalize((string) $read));
        }
    }

    public function test_a_code_cannot_belong_to_two_items(): void
    {
        $other = $this->another();
        $this->add($other, '8901234567890')->assertSuccessful();

        $this->add($this->item, '8901234567890')->assertStatus(422)->assertJsonPath('message', 'The code 8901234567890 already belongs to Dolo 500.');

        // Free again once its item is deleted
        $other->delete();
        $this->add($this->item, '8901234567890')->assertSuccessful();
        $this->assertSame($this->item->id, ItemBarcode::sole()->item_id);
    }

    public function test_the_item_form_replaces_the_codes_and_other_edits_keep_them(): void
    {
        $this->add($this->item, 'A1');
        $this->add($this->item, 'B2');

        $this->putJson("/api/v1/items/{$this->item->id}", ['name' => 'New name'])->assertOk()->assertJsonCount(2, 'data.barcodes');
        $this->putJson("/api/v1/items/{$this->item->id}", ['barcodes' => [['barcode' => 'B2'], ['barcode' => 'C3', 'unit' => 'BOX']]])->assertOk();
        $this->assertEqualsCanonicalizing(['B2', 'C3'], $this->item->barcodes()->pluck('barcode')->all());

        // A removed code can be used by another item
        $this->add($this->another(), 'A1')->assertSuccessful();
    }

    public function test_an_item_whose_code_is_taken_is_not_created(): void
    {
        $body = ['name' => 'Tea', 'unit' => 'PCS', 'igst' => 5, 'sgst' => 2.5, 'cgst' => 2.5, 'barcodes' => [['barcode' => 'A1']]];
        $this->postJson('/api/v1/items', $body)->assertCreated()->assertJsonPath('data.barcodes.0.barcode', 'A1');

        $this->postJson('/api/v1/items', ['name' => 'Coffee'] + $body)->assertStatus(422);
        $this->assertDatabaseMissing('items', ['name' => 'Coffee']);
    }

    public function test_codes_are_private_to_a_company_and_need_the_edit_permission(): void
    {
        $this->add($this->item, 'A1')->assertSuccessful();

        Sanctum::actingAs($this->makeUser($this->company, 'salesman'));
        $this->add($this->item, 'B2')->assertForbidden();

        Sanctum::actingAs($this->otherUser);
        $this->assertGreaterThanOrEqual(403, $this->add($this->item, 'B2')->status());
        $theirs = Item::factory()->create(['company_id' => $this->otherUser->company_id]);
        $this->add($theirs, 'A1')->assertSuccessful();
        $this->assertSame([$theirs->id], array_column($this->getJson('/api/v1/sync/pull')->json('data.item_barcodes'), 'item_id'));
    }

    public function test_sync_sends_codes_and_reports_removed_ones(): void
    {
        $this->add($this->item, 'A1', 'BOX');
        $this->getJson('/api/v1/sync/pull')->assertJsonPath('data.item_barcodes.0.barcode', 'A1')->assertJsonPath('data.item_barcodes.0.unit', 'BOX');

        $this->putJson("/api/v1/items/{$this->item->id}", ['barcodes' => []])->assertOk();
        $this->assertNotNull($this->getJson('/api/v1/sync/pull')->json('data.item_barcodes.0.deleted_at'));
    }
}
