using Loom.Core.Common;
using Loom.Core.Enums;

namespace Loom.Tests.Unit;

public class RepeatMathTests
{
    private static DateOnly D(int y, int m, int d) => new(y, m, d);

    [Fact]
    public void Next_steps_months_from_the_source_day_not_cumulatively()
    {
        Assert.Equal(D(2027, 2, 28), RepeatMath.Next(D(2027, 1, 31), D(2027, 2, 1), 1, RepeatUnit.month));
        Assert.Equal(D(2027, 3, 31), RepeatMath.Next(D(2027, 1, 31), D(2027, 3, 1), 1, RepeatUnit.month));
    }

    [Fact]
    public void Next_keeps_a_yearly_date_across_leap_years()
    {
        Assert.Equal(D(2028, 3, 10), RepeatMath.Next(D(2027, 3, 10), D(2027, 3, 10), 1, RepeatUnit.year));
        Assert.Equal(D(2029, 2, 28), RepeatMath.Next(D(2028, 2, 29), D(2028, 3, 1), 1, RepeatUnit.year));
        Assert.Equal(D(2032, 2, 29), RepeatMath.Next(D(2028, 2, 29), D(2031, 3, 1), 1, RepeatUnit.year));
    }

    [Fact]
    public void Next_skips_steps_already_behind_today()
    {
        Assert.Equal(D(2027, 7, 15), RepeatMath.Next(D(2027, 1, 15), D(2027, 6, 20), 2, RepeatUnit.month));
        Assert.Equal(D(2026, 11, 9), RepeatMath.Next(D(2026, 10, 5), D(2026, 11, 2), 1, RepeatUnit.week));
        Assert.Equal(D(2026, 11, 7), RepeatMath.Next(D(2026, 11, 5), D(2026, 11, 2), 2, RepeatUnit.day));
    }
}
