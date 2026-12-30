<?php

namespace Tests\Feature;

use Tests\TestCase;

class ExampleTest extends TestCase
{
    /** The desktop apps ask this address whether the server can be reached. */
    public function test_the_health_address_answers(): void
    {
        $this->get('/up')->assertOk();
    }
}
