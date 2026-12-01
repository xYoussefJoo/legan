namespace Legan.Application.Abstractions;

// Serialises every write to the schedule document: WaitAsync before reading for a write, Release in a finally.
public interface IWriteGate
{
    Task WaitAsync();
    void Release();
}
