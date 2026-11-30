-- Inventario: un ítem puede marcarse "encontrado" a mano (por ejemplo, si está en altura y no se puede escanear).
-- Queda registrado para que se sepa qué se verificó con el lector y qué a ojo.

alter table public.control_items add column manual boolean not null default false;
