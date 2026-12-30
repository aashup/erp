<?php

return [

    /*
     * Who may sign in to the server console under /api and open Telescope. Read this instead of
     * env(), which returns nothing once `php artisan config:cache` has run.
     */
    'allowed_emails' => array_values(array_filter(array_map('trim', explode(',', (string) env('TELESCOPE_ALLOWED_EMAILS', ''))))),

];
