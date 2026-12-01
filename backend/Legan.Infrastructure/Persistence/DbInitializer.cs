using Legan.Application.Abstractions;

namespace Legan.Infrastructure.Persistence;

public static class DbInitializer
{
    // Creates the database on first run and fills row 1 from seed.json when the State table is empty.
    public static void EnsureSeeded(AppDb db, ISeedSource seed)
    {
        db.Database.EnsureCreated();
        if (!db.State.Any())
            db.State.Add(new StateRow { Id = 1, Json = seed.ReadSeedJson() });
        db.SaveChanges();
    }
}
