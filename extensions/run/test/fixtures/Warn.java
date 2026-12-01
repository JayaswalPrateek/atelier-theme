import java.util.ArrayList;
import java.util.List;

public class Warn {
    @SuppressWarnings("rawtypes")
    static List raw() { return new ArrayList(); }
    public static void main(String[] args) {
        List<String> xs = raw();
        System.out.println(xs.size());
    }
}
