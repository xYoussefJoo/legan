using Microsoft.Data.Sqlite;

namespace Legan.Tests.Support;

// A database exactly as the pre-migration build made it (EnsureCreated): State + Users, no __EFMigrationsHistory.
public static class OldFormatDb
{
    public const string Ddl = """
        CREATE TABLE "State" (
            "Id" INTEGER NOT NULL CONSTRAINT "PK_State" PRIMARY KEY AUTOINCREMENT,
            "Json" TEXT NOT NULL
        );
        CREATE TABLE "Users" (
            "Id" INTEGER NOT NULL CONSTRAINT "PK_Users" PRIMARY KEY AUTOINCREMENT,
            "Username" TEXT NOT NULL,
            "Name" TEXT NOT NULL,
            "Role" TEXT NOT NULL,
            "Hash" TEXT NOT NULL
        );
        """;

    // Rows 1/2/3 (schedule, archive, audit) are written only for the documents given.
    public static void Create(string path, string? stateJson, string? archiveJson = null, string? auditJson = null)
    {
        using var conn = new SqliteConnection("Data Source=" + path + ";Pooling=False");
        conn.Open();
        Exec(conn, Ddl);
        foreach (var (id, json) in new[] { (1, stateJson), (2, archiveJson), (3, auditJson) })
            if (json != null) Exec(conn, "INSERT INTO State (Id, Json) VALUES ($id, $j)", ("$id", id), ("$j", json));
    }

    static void Exec(SqliteConnection conn, string sql, params (string Name, object Value)[] args)
    {
        using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (n, v) in args) cmd.Parameters.AddWithValue(n, v);
        cmd.ExecuteNonQuery();
    }
}
