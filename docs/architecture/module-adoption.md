# Module adoption

The command-upload platform feature owns only the portable settlement ordering
and narrow PowerSync uploader. Composition exposes the portable, PowerSync and
Get Modular surfaces. The portable application ports remain engine-neutral;
optional composition contracts expose their PowerSync and Get Modular types.
The fixture and tooling roots are not shipped as production package modules;
they remain governed and type-checked. FMS v1.1 and CMS are pinned in the
machine-readable profile. Native checks are independent from central repository
admission and public release. No exception or deviation is asserted.

The disposable `fixtures/powersync-node/init.sql` is test infrastructure, not a
production migration or a published asset. It remains in the governed fixture
boundary and is executed by the real PostgreSQL initialization and replication
journey. The production asset inventory is empty until a real library-owned
asset exists; this does not exclude a production file from quality coverage.
