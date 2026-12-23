<?php
declare(strict_types=1);

final class Router {
    public function dispatch(string $path): string {
        return match ($path) {
            '/health' => 'ok',
            default => 'not-found',
        };
    }
}
