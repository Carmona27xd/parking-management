CREATE TABLE vehicle (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    plate varchar(10) NOT NULL UNIQUE,
    brand varchar(60),
    model varchar(60),
    color varchar(60),
    UNIQUE (id, plate)
);

INSERT INTO vehicle (plate) SELECT DISTINCT plate FROM stay;
ALTER TABLE stay ADD COLUMN vehicle_id bigint, ADD COLUMN brand varchar(60),
    ADD COLUMN model varchar(60), ADD COLUMN color varchar(60);
UPDATE stay s SET vehicle_id = v.id FROM vehicle v WHERE v.plate = s.plate;
ALTER TABLE stay ALTER COLUMN vehicle_id SET NOT NULL,
    ADD FOREIGN KEY (vehicle_id, plate) REFERENCES vehicle (id, plate);
CREATE INDEX stay_vehicle_idx ON stay (vehicle_id);

-- Resolve identity atomically for admissions and imports. Earlier visits keep their own details.
CREATE FUNCTION assign_vehicle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO vehicle (plate, brand, model, color)
    VALUES (NEW.plate, NEW.brand, NEW.model, NEW.color)
    ON CONFLICT (plate) DO UPDATE SET
        brand = coalesce(EXCLUDED.brand, vehicle.brand),
        model = coalesce(EXCLUDED.model, vehicle.model),
        color = coalesce(EXCLUDED.color, vehicle.color)
    RETURNING id INTO NEW.vehicle_id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER stay_vehicle BEFORE INSERT ON stay
    FOR EACH ROW EXECUTE FUNCTION assign_vehicle();
