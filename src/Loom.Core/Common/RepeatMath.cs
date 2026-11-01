using Loom.Core.Enums;

namespace Loom.Core.Common;

/// <summary>
/// Where "Do again" lands. Steps count from the source day itself, never cumulatively, so a monthly
/// item on the 31st lands on the last day of short months and returns to the 31st, and a yearly one
/// on 29 February lands on the 28th outside leap years. <c>client/src/lib/repeat.ts</c> mirrors it.
/// </summary>
public static class RepeatMath
{
    public static int MaxEvery(RepeatUnit unit) => unit switch
    {
        RepeatUnit.day => 365,
        RepeatUnit.week => 52,
        RepeatUnit.month => 24,
        _ => 10,
    };

    public static DateOnly Step(DateOnly from, int steps, int every, RepeatUnit unit) => unit switch
    {
        RepeatUnit.day => from.AddDays(steps * every),
        RepeatUnit.week => from.AddDays(steps * every * 7),
        RepeatUnit.month => from.AddMonths(steps * every),
        _ => from.AddYears(steps * every),
    };

    /// <summary>The first step after <paramref name="today"/>, at least one step from <paramref name="from"/>.</summary>
    public static DateOnly Next(DateOnly from, DateOnly today, int every, RepeatUnit unit)
    {
        // An under-estimate of the steps already behind us, then walk forward.
        var maxDaysPerStep = unit switch
        {
            RepeatUnit.day => every,
            RepeatUnit.week => every * 7,
            RepeatUnit.month => every * 31,
            _ => every * 366,
        };
        var steps = Math.Max(1, (today.DayNumber - from.DayNumber) / maxDaysPerStep);
        while (Step(from, steps, every, unit) <= today) steps++;
        return Step(from, steps, every, unit);
    }
}
